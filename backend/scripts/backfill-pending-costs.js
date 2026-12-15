/**
 * Backfills the pending costs of sales made beyond stock before pending costs were recorded
 * (see cost-pending.service), so their cost is settled at the cost of the stock that came in.
 *
 *   pnpm --filter backend backfill:pending-costs                  (dry run: prints the changes)
 *   pnpm --filter backend backfill:pending-costs --apply          (changes the database)
 *   pnpm --filter backend backfill:pending-costs --product <id>   (one product only)
 *
 * - Replays each product's stock ledger by the live rules: a sale that takes its stock at both
 *   locations further below zero opens pending costs at the cost its lines used, each later
 *   increase fills them oldest sale first (settled at the cost of a costed receipt, else closed),
 *   and a void or restocked return first cancels its own sale's.
 * - Writes the PendingCost rows, their SaleCostAdjustment records (made by no user) and the sale
 *   lines' costAdjustment and costPending, one transaction per product. Never changes lineCost,
 *   stock or avgCost.
 * - Skips a product that already has pending costs, so a second run changes nothing, and one
 *   whose replayed open pending differs from its stock below zero now.
 * - Run it while no one is selling.
 */
const mongoose = require('mongoose');
const { config } = require('../src/config/env');
const { PRICE_UNIT_SIZE, lineTotal, mulDivRound } = require('../src/lib/pricing');
const { runInTransaction } = require('../src/lib/transaction');
const { Expense } = require('../src/models/Expense');
const { PendingCost } = require('../src/models/PendingCost');
const { ProcessingOrder } = require('../src/models/ProcessingOrder');
const { Product } = require('../src/models/Product');
const { PurchaseOrder } = require('../src/models/PurchaseOrder');
const { Sale } = require('../src/models/Sale');
const { SaleCostAdjustment } = require('../src/models/SaleCostAdjustment');
const { Stock } = require('../src/models/Stock');
const { StockConversion } = require('../src/models/StockConversion');
const { StockCount } = require('../src/models/StockCount');
const { StockMovement } = require('../src/models/StockMovement');
const { objectId } = require('../src/validators/common.validators');

const USAGE = 'Usage: backfill:pending-costs [--apply] [--product <product id>]';
// Increases whose `unitCost` is the actual cost per price unit of the stock that came in.
const COSTED_TYPES = new Set(['purchase_receive', 'opening', 'adjustment']);
// Increases carrying a cost from other stock; 0 means it had none.
const CARRIED_TYPES = new Set(['convert_in', 'processing_in', 'processing_return']);
// The document number that names a movement's source (its `ref.kind`) on a cost adjustment.
const SOURCE_LABELS = Object.freeze({
  purchase_order: [PurchaseOrder, 'poNumber'],
  sale: [Sale, 'invoiceNo'],
  conversion: [StockConversion, 'conversionNumber'],
  stock_count: [StockCount, 'countNumber'],
  expense: [Expense, 'expenseNumber'],
  processing: [ProcessingOrder, 'processingNumber'],
});
const UNIT_NAMES = Object.freeze({
  weight: { base: 'g', price: 'kg' },
  volume: { base: 'ml', price: 'L' },
  piece: { base: 'pcs', price: 'pc' },
});

const sum = (values) => values.reduce((total, value) => total + value, 0);

// Oldest sale first, the order fillPendingCosts resolves them in.
const bySoldAt = (a, b) => a.soldAt - b.soldAt || String(a._id).localeCompare(String(b._id));

/**
 * The cost an increase resolves pending costs at, as the live flow passes it: the landed cost of
 * a purchase receipt, the cost of a stock in, the cost a conversion or processing carried (0 when
 * it had none), else null to close them at their provisional cost.
 */
function fillCost(movement) {
  if (CARRIED_TYPES.has(movement.type)) {
    return movement.unitCost > 0 ? movement.unitCost : null;
  }
  return COSTED_TYPES.has(movement.type) ? (movement.unitCost ?? null) : null;
}

/** The movement's ref, else its type, as fillAfterIncrease names the source. */
const sourceOf = ({ ref, type }) =>
  ref?.kind ? { kind: ref.kind, id: ref.id, label: '' } : { kind: type, id: null, label: '' };

/** The product's hole (its stock below zero at both locations) before and after each movement. */
function toSteps(movements) {
  const balances = new Map();
  const hole = () => Math.max(-sum([...balances.values()]), 0);
  const steps = [];
  for (const movement of movements) {
    // From the movement's own balance, so a change made outside the ledger still counts.
    balances.set(movement.location, movement.balanceAfter - movement.quantity);
    const before = hole();
    balances.set(movement.location, movement.balanceAfter);
    const last = steps.at(-1);
    // A sale's movements at both locations are one step: its shortfall is all the hole it added.
    if (
      movement.type === 'sale' &&
      last?.movement.type === 'sale' &&
      last.movement.ref.id.equals(movement.ref.id)
    ) {
      last.after = hole();
    } else {
      steps.push({ movement, before, after: hole() });
    }
  }
  return steps;
}

/**
 * The pending costs of a sale `short` base units beyond stock, as recordShortfall opens them: on
 * the product's last lines first, at the cost per price unit each line's `lineCost` used.
 */
function openShortfall(sale, productId, short) {
  const lines = sale.items.filter((line) => line.product.equals(productId));
  let left = short;
  const shares = lines
    .toReversed()
    .map((line) => {
      const share = Math.min(line.quantity, left);
      left -= share;
      return share;
    })
    .reverse();
  return lines.flatMap((line, index) =>
    shares[index] > 0
      ? [
          {
            _id: new mongoose.Types.ObjectId(),
            product: line.product,
            productName: line.name,
            unitType: line.unitType,
            sale: sale._id,
            invoiceNo: sale.invoiceNo,
            lineId: line._id,
            soldAt: sale.createdAt,
            quantity: shares[index],
            remaining: shares[index],
            provisionalUnitCost: mulDivRound(
              line.lineCost,
              PRICE_UNIT_SIZE[line.unitType],
              line.quantity,
            ),
            status: 'open',
          },
        ]
      : [],
  );
}

/** Per restocked return of the sale that restocked this product: line id to restocked quantity. */
function restockedReturns(sale, productId) {
  const lineIds = new Set(
    sale.items.filter((line) => line.product.equals(productId)).map((line) => String(line._id)),
  );
  return sale.returns
    .map((saleReturn) =>
      saleReturn.items.filter((item) => item.restock && lineIds.has(String(item.lineId))),
    )
    .filter((items) => items.length > 0)
    .map((items) => new Map(items.map((item) => [String(item.lineId), item.quantity])));
}

/**
 * Replays one product's ledger in memory by the rules of cost-pending.service. Returns the
 * pending cost rows as they stand at the end and the adjustments that resolved them. `sales`
 * maps the id of each sale that went short to the sale.
 */
function replayLedger(productId, steps, sales) {
  const rows = [];
  const adjustments = [];
  // Per sale, its restocked returns not replayed yet; each made one sale_return movement.
  const returnsLeft = new Map();
  const openRows = () => rows.filter((row) => row.status === 'open').sort(bySoldAt);

  const resolve = (row, quantity, { kind, unitCost, source }) => {
    row.remaining -= quantity;
    row.status = row.remaining === 0 ? kind : 'open';
    const amount =
      lineTotal(quantity, unitCost, row.unitType) -
      lineTotal(quantity, row.provisionalUnitCost, row.unitType);
    adjustments.push({ row, quantity, kind, unitCost, amount, source });
  };

  // All of the sale's open pending costs, or per line at most `quantities`.
  const cancel = (sale, quantities = null) => {
    for (const row of openRows().filter((open) => open.sale.equals(sale._id))) {
      const quantity = quantities
        ? Math.min(row.remaining, quantities.get(String(row.lineId)) ?? 0)
        : row.remaining;
      if (quantity > 0) {
        const source = { kind: 'sale', id: sale._id, label: '' };
        resolve(row, quantity, { kind: 'cancelled', unitCost: row.provisionalUnitCost, source });
      }
    }
  };

  const fill = (movement, hole) => {
    const unitCost = fillCost(movement);
    const open = openRows();
    let excess = sum(open.map((row) => row.remaining)) - hole;
    for (const row of open) {
      if (excess <= 0) {
        break;
      }
      const quantity = Math.min(row.remaining, excess);
      resolve(row, quantity, {
        kind: unitCost === null ? 'closed' : 'settled',
        unitCost: unitCost ?? row.provisionalUnitCost,
        source: sourceOf(movement),
      });
      excess -= quantity;
    }
  };

  for (const { movement, before, after } of steps) {
    const saleId = String(movement.ref?.id);
    const sale = sales.get(saleId);
    if (movement.type === 'sale' && after > before) {
      rows.push(...openShortfall(sale, productId, after - before));
    } else if (movement.type === 'sale_void' && sale) {
      cancel(sale);
    } else if (movement.type === 'sale_return' && sale) {
      if (!returnsLeft.has(saleId)) {
        returnsLeft.set(saleId, restockedReturns(sale, productId));
      }
      cancel(sale, returnsLeft.get(saleId).shift() ?? new Map());
    }
    // Transfers only move stock between locations, so they resolve nothing.
    if (movement.quantity > 0 && movement.type !== 'transfer_in') {
      fill(movement, after);
    }
  }
  return { rows, adjustments };
}

/** Sets each adjustment's source label to its document's number. */
async function labelSources(adjustments, session) {
  for (const [kind, [Model, field]] of Object.entries(SOURCE_LABELS)) {
    const ofKind = adjustments.filter((adjustment) => adjustment.source.kind === kind);
    if (ofKind.length === 0) {
      continue;
    }
    const docs = await Model.find({ _id: { $in: ofKind.map(({ source }) => source.id) } }, field)
      .session(session)
      .lean();
    const labels = new Map(docs.map((doc) => [String(doc._id), doc[field]]));
    for (const { source } of ofKind) {
      source.label = labels.get(String(source.id)) ?? '';
    }
  }
}

/**
 * What to write for one product: `tracked` (it already has pending costs), `mismatch` (the
 * replay leaves `open` pending but its stock is `hole` below zero) or `backfill`. Null when it
 * has nothing to backfill.
 */
async function planProduct(product, session = null) {
  if (await PendingCost.exists({ product: product._id }).session(session)) {
    return { product, status: 'tracked' };
  }
  const movements = await StockMovement.find(
    { product: product._id },
    'location type quantity balanceAfter unitCost ref',
  )
    .sort({ createdAt: 1, _id: 1 })
    .session(session)
    .lean();
  const steps = toSteps(movements);
  const shortSaleIds = steps
    .filter(({ movement, before, after }) => movement.type === 'sale' && after > before)
    .map(({ movement }) => movement.ref.id);
  const sales = await Sale.find(
    { _id: { $in: shortSaleIds } },
    'invoiceNo createdAt items returns.items',
  )
    .session(session)
    .lean();
  const { rows, adjustments } = replayLedger(
    product._id,
    steps,
    new Map(sales.map((sale) => [String(sale._id), sale])),
  );

  const stock = await Stock.find({ product: product._id }, 'quantity').session(session).lean();
  const hole = Math.max(-sum(stock.map((row) => row.quantity)), 0);
  const open = sum(rows.map((row) => row.remaining));
  if (open !== hole) {
    return { product, status: 'mismatch', open, hole };
  }
  if (rows.length === 0) {
    return null;
  }
  await labelSources(adjustments, session);
  return {
    product,
    status: 'backfill',
    rows,
    adjustments,
    open,
    amount: sum(adjustments.map((adjustment) => adjustment.amount)),
  };
}

/** Writes the plan's documents the way the live flow does, adding each line's adjustments. */
async function writePlan({ rows, adjustments }, session) {
  await PendingCost.insertMany(rows, { session });
  await SaleCostAdjustment.create(
    adjustments.map(({ row, quantity, kind, unitCost, amount, source }) => ({
      pending: row._id,
      sale: row.sale,
      invoiceNo: row.invoiceNo,
      lineId: row.lineId,
      product: row.product,
      productName: row.productName,
      quantity,
      fromUnitCost: row.provisionalUnitCost,
      toUnitCost: unitCost,
      amount,
      kind,
      source,
    })),
    { session, ordered: true },
  );
  await Sale.bulkWrite(
    rows.map((row) => ({
      updateOne: {
        filter: { _id: row.sale },
        update: {
          $inc: {
            'items.$[line].costAdjustment': sum(
              adjustments.filter((adjustment) => adjustment.row === row).map(({ amount }) => amount),
            ),
          },
          $set: { 'items.$[line].costPending': row.remaining },
        },
        arrayFilters: [{ 'line._id': row.lineId }],
      },
    })),
    { session },
  );
}

/** The product asked for, else every product whose stock has been below zero, by name. */
async function findProducts(productId) {
  const ids = productId
    ? [productId]
    : [
        ...(await StockMovement.distinct('product', { balanceAfter: { $lt: 0 } })),
        ...(await Stock.distinct('product', { quantity: { $lt: 0 } })),
      ];
  const products = await Product.find({ _id: { $in: ids } }, 'name unitType')
    .sort({ name: 1, _id: 1 })
    .lean();
  if (productId && products.length === 0) {
    throw new Error(`Product ${productId} not found`);
  }
  return products;
}

/**
 * Plans every product, and with `apply` writes each one's plan in its own transaction.
 * Returns the plans of the products with something to backfill or skip.
 */
async function backfillPendingCosts({ apply = false, productId = null } = {}) {
  const plans = [];
  for (const product of await findProducts(productId)) {
    const plan = apply
      ? await runInTransaction(async (session) => {
          const planned = await planProduct(product, session);
          if (planned?.status === 'backfill') {
            await writePlan(planned, session);
          }
          return planned;
        })
      : await planProduct(product);
    if (plan) {
      plans.push(plan);
    }
  }
  return plans;
}

const rupees = (paisa) => `${paisa < 0 ? '-' : '+'}Rs ${(Math.abs(paisa) / 100).toFixed(2)}`;
const unitCostText = (paisa, unitType) =>
  `Rs ${(paisa / 100).toFixed(2)}/${UNIT_NAMES[unitType].price}`;
const quantityText = (quantity, unitType) => `${quantity} ${UNIT_NAMES[unitType].base}`;
const dateText = (date) => `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC`;

function formatPlan({ product, status, rows, adjustments, open, hole, amount }) {
  const name = `${product.name} (${product._id})`;
  const quantity = (value) => quantityText(value, product.unitType);
  if (status === 'tracked') {
    return [`${name}: skipped, it already has pending costs`];
  }
  if (status === 'mismatch') {
    return [
      `${name}: skipped, the replay leaves ${quantity(open)} pending but its stock is ` +
        `${quantity(hole)} below zero`,
    ];
  }
  return [
    `${name}: ${rupees(amount)}`,
    ...rows.flatMap((row) => [
      `  ${row.invoiceNo}  ${dateText(row.soldAt)}  short ${quantity(row.quantity)} at ` +
        unitCostText(row.provisionalUnitCost, product.unitType),
      ...adjustments
        .filter((adjustment) => adjustment.row === row)
        .map(
          ({ quantity: resolved, kind, source, unitCost, amount: change }) =>
            `    ${quantity(resolved)} ${kind} by ${source.label || source.kind} at ` +
            `${unitCostText(unitCost, product.unitType)}: ${rupees(change)}`,
        ),
    ]),
    `  open pending left: ${quantity(open)}`,
  ];
}

/** The report lines: each product, then the total cost change. */
function formatReport(plans) {
  const backfilled = plans.filter((plan) => plan.status === 'backfill');
  return [
    ...plans.flatMap(formatPlan),
    `Total cost change: ${rupees(sum(backfilled.map((plan) => plan.amount)))} for ` +
      `${backfilled.length} product(s), ${plans.length - backfilled.length} skipped`,
  ];
}

function parseArgs(argv = process.argv.slice(2)) {
  const index = argv.indexOf('--product');
  const productId = index === -1 ? null : argv[index + 1];
  if (productId !== null && !objectId('product id').safeParse(productId).success) {
    throw new Error(USAGE);
  }
  return { apply: argv.includes('--apply'), productId };
}

async function main() {
  const { apply, productId } = parseArgs();
  await mongoose.connect(config.mongodbUri, { serverSelectionTimeoutMS: 10_000 });

  try {
    for (const line of formatReport(await backfillPendingCosts({ apply, productId }))) {
      console.log(`[backfill-pending-costs] ${line}`);
    }
    console.log(
      apply
        ? '[backfill-pending-costs] Done.'
        : '[backfill-pending-costs] Dry run, nothing changed. Run again with --apply to write it.',
    );
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`[backfill-pending-costs] Failed: ${error.message}`);
    process.exit(1);
  });
}

module.exports = { backfillPendingCosts, formatReport, parseArgs };
