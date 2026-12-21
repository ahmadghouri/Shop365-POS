import { CircleHelp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';

// Each figure of the stock overview: its formula and worked examples
// as [situation, working, result].
const SECTIONS = [
  {
    title: 'Costs and prices',
    figures: [
      {
        name: 'Avg cost',
        formula:
          '(stock on hand × old avg cost + quantity received × new cost) ÷ (stock on hand + quantity received)',
        examples: [
          ['10 kg at Rs 100 in stock, 10 kg at Rs 120 received', '(10×100 + 10×120) ÷ 20', 'Rs 110'],
          ['1 pc at Rs 100 in stock, 50 pcs at Rs 120 received', '(1×100 + 50×120) ÷ 51', 'Rs 119.61'],
          ['Stock is 0, 50 pcs at Rs 120 received', '(0×100 + 50×120) ÷ 50', 'Rs 120'],
          [
            'Stock is -5 (sold before it arrived), 50 pcs at Rs 120 received',
            'Minus counts as 0: (0 + 50×120) ÷ 50',
            'Rs 120',
          ],
        ],
        note: 'The cost includes kaat, tax and the supplier discount.',
      },
      {
        name: 'Last cost',
        formula: 'The cost of the latest purchase received',
        examples: [['Bought at Rs 110, then at Rs 130', 'Latest purchase', 'Rs 130']],
      },
      {
        name: 'Sale price',
        formula: 'The price per kg, L or piece (offer, pack and promo prices are not used here)',
        examples: [['Atta sells at Rs 150/kg, a 5 kg bag at Rs 700', 'Price per kg only', 'Rs 150']],
      },
    ],
  },
  {
    title: 'Stock (now)',
    figures: [
      {
        name: 'Stock value',
        formula: 'Stock × avg cost',
        examples: [
          ['100 kg, avg cost Rs 120', '100 × 120', 'Rs 12,000'],
          ['Shop stock is -3 pcs', 'Minus counts as 0', 'Rs 0'],
        ],
      },
      {
        name: 'Retail value',
        formula: 'Stock × sale price',
        examples: [['100 kg, sale price Rs 150', '100 × 150', 'Rs 15,000']],
      },
      {
        name: 'Expected profit',
        formula: 'Retail value - stock value (if all the stock sells at the sale price)',
        examples: [
          ['Retail Rs 15,000, stock value Rs 12,000', '15,000 - 12,000', 'Rs 3,000'],
          [
            '10 pcs at Rs 100, never bought so no cost yet',
            'Left out, so it does not look like pure profit',
            '- (No cost)',
          ],
        ],
      },
      {
        name: 'Expected margin %',
        formula: 'Expected profit ÷ retail value × 100',
        examples: [['Profit Rs 3,000, retail Rs 15,000', '3,000 ÷ 15,000 × 100', '20%']],
      },
    ],
  },
  {
    title: 'Sales (in the chosen days)',
    figures: [
      {
        name: 'Sold',
        formula: 'Quantity sold on completed bills - quantity returned',
        examples: [
          ['50 kg sold, 10 kg returned', '50 - 10', '40 kg'],
          ['A bill of 5 kg was voided', 'Voided bills are not counted', '0 kg'],
        ],
      },
      {
        name: 'Revenue',
        formula: 'What the customer paid for the item (after discounts) - refunds',
        examples: [
          ['40 kg at Rs 150, no discount', '40 × 150', 'Rs 6,000'],
          [
            'Rice Rs 280 on an Rs 880 bill with Rs 88 off',
            'Rice share of the discount: 280 ÷ 880 × 88 = 28, so 280 - 28',
            'Rs 252',
          ],
        ],
      },
      {
        name: 'Discount',
        formula: "Item discount + the item's share of the bill discount",
        examples: [
          [
            'Rice Rs 300 with Rs 20 off, then Rs 88 off the Rs 880 bill',
            '20 + (280 ÷ 880 × 88 = 28)',
            'Rs 48',
          ],
        ],
        note: 'Revenue is already after the discount, so it is not taken off again.',
      },
      {
        name: 'Profit earned',
        formula: 'Revenue - cost of what was sold (the avg cost at the moment of each sale)',
        examples: [
          ['Revenue Rs 6,000, 40 kg sold at avg cost Rs 120', '6,000 - (40 × 120)', 'Rs 1,200'],
          [
            '5 pcs sold before the stock arrived',
            'Their cost is added when the purchase is received',
            'Cost pending',
          ],
        ],
        note: 'Returned goods put back on the shelf give their cost back.',
      },
      {
        name: 'Sold margin %',
        formula: 'Profit earned ÷ revenue × 100',
        examples: [['Profit Rs 1,200, revenue Rs 6,000', '1,200 ÷ 6,000 × 100', '20%']],
      },
    ],
  },
  {
    title: 'Stock loss (in the chosen days)',
    figures: [
      {
        name: 'Written off',
        formula:
          'Quantity on write-offs (dead, damaged, expired) approved in the chosen days',
        examples: [
          ['4 pcs damaged, approved on 10-Dec', 'Counted on the day it was approved', '4 pcs'],
          ['3 pcs asked, still waiting for approval', 'Not approved yet, so not counted', '0 pcs'],
        ],
        note: 'With a location chosen, only that location is counted. Sales always count the whole shop.',
      },
      {
        name: 'Loss',
        formula: 'Written off × avg cost at the moment of approval',
        examples: [
          ['4 pcs, avg cost Rs 180 on approval', '4 × 180', 'Rs 720'],
          ['500 g, avg cost Rs 400/kg', '0.5 × 400', 'Rs 200'],
        ],
        note: 'A later change in avg cost does not change a loss already approved. No cost means the product had no cost on approval, so the real loss is higher.',
      },
      {
        name: 'Profit after loss',
        formula: 'Profit earned - loss',
        examples: [
          ['Profit earned Rs 1,200, loss Rs 720', '1,200 - 720', 'Rs 480'],
          ['Nothing sold, loss Rs 720', '0 - 720', '-Rs 720'],
        ],
        note: 'Goods the supplier takes back are a supplier return, not a loss.',
      },
    ],
  },
  {
    title: 'Margin is on the sale price, not on the cost',
    figures: [
      {
        name: 'Margin vs markup',
        formula: 'Margin = profit ÷ sale price × 100 (this is what the reports show)',
        examples: [
          ['Cost Rs 120, price Rs 150: margin', '30 ÷ 150 × 100', '20%'],
          ['Same item: profit on cost (markup, not shown)', '30 ÷ 120 × 100', '25%'],
        ],
      },
    ],
  },
  {
    title: 'Cards and totals',
    figures: [
      {
        name: 'Cards',
        formula: 'Every product, whatever the search or filters',
        examples: [],
      },
      {
        name: 'Totals row',
        formula: 'Only the products in the list (search, category, location and stock filter applied)',
        examples: [],
      },
    ],
  },
];

function Examples({ name, examples }) {
  if (examples.length === 0) {
    return null;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">{`${name} examples`}</caption>
        <thead>
          <tr className="border-b text-left text-muted-foreground">
            <th className="py-1 pr-3 font-medium">Situation</th>
            <th className="py-1 pr-3 font-medium">Working</th>
            <th className="py-1 text-right font-medium">Result</th>
          </tr>
        </thead>
        <tbody>
          {examples.map(([situation, working, result]) => (
            <tr key={situation} className="border-b last:border-0">
              <td className="py-1.5 pr-3 align-top">{situation}</td>
              <td className="py-1.5 pr-3 align-top tabular-nums">{working}</td>
              <td className="py-1.5 text-right align-top font-medium whitespace-nowrap tabular-nums">
                {result}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A button that opens how each figure of the stock overview is worked out, with examples. */
export function StockOverviewHelp() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="outline">
          <CircleHelp aria-hidden="true" />
          How it is calculated
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85svh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>How the stock overview is calculated</DialogTitle>
          <DialogDescription>
            Each figure with its formula and worked examples.
          </DialogDescription>
        </DialogHeader>
        {SECTIONS.map((section) => (
          <section key={section.title} className="grid gap-3">
            <h3 className="text-base font-semibold">{section.title}</h3>
            {section.figures.map((figure) => (
              <div key={figure.name} className="grid gap-2 rounded-md border p-3">
                <div>
                  <h4 className="font-medium">{figure.name}</h4>
                  <p className="text-sm text-muted-foreground">{figure.formula}</p>
                </div>
                <Examples name={figure.name} examples={figure.examples} />
                {figure.note && <p className="text-xs text-muted-foreground">{figure.note}</p>}
              </div>
            ))}
          </section>
        ))}
      </DialogContent>
    </Dialog>
  );
}
