import { Route, Routes } from 'react-router';
import { env } from '@/config/env';
import { AppLayout } from '@/components/layout/AppLayout';
import { PAGE_ACCESS } from '@/features/auth/roles';
import { ProtectedRoute, PublicOnlyRoute, RoleRoute } from '@/features/auth/route-guards';
import { OfflineSync } from '@/features/offline/OfflineSync';
import { PosLayout } from '@/features/pos/PosLayout';
import { AuditLogPage } from '@/pages/AuditLogPage';
import { AutoOrdersPage } from '@/pages/AutoOrdersPage';
import { CashCountsPage } from '@/pages/CashCountsPage';
import { CategoriesPage } from '@/pages/CategoriesPage';
import { ConversionsPage } from '@/pages/ConversionsPage';
import { CustomerDetailPage } from '@/pages/CustomerDetailPage';
import { CustomersPage } from '@/pages/CustomersPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { DeliveryChargesPage } from '@/pages/DeliveryChargesPage';
import { ExpensesPage } from '@/pages/ExpensesPage';
import { ExpiryPage } from '@/pages/ExpiryPage';
import { FinancePage } from '@/pages/FinancePage';
import { ForgotPasswordPage } from '@/pages/ForgotPasswordPage';
import { LoginPage } from '@/pages/LoginPage';
import { MoneyAccountPage } from '@/pages/MoneyAccountPage';
import { MoneyAccountsPage } from '@/pages/MoneyAccountsPage';
import { MovementsPage } from '@/pages/MovementsPage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { PosPage } from '@/pages/PosPage';
import { OnlineOrdersPage } from '@/pages/OnlineOrdersPage';
import { PriceChangePage } from '@/pages/PriceChangePage';
import { ProcessingDetailPage } from '@/pages/ProcessingDetailPage';
import { ProcessingPage } from '@/pages/ProcessingPage';
import { ProductsPage } from '@/pages/ProductsPage';
import { ProductReportPage } from '@/pages/ProductReportPage';
import { ProfilePage } from '@/pages/ProfilePage';
import { PurchaseOrderDetailPage } from '@/pages/PurchaseOrderDetailPage';
import { PurchaseOrderFormPage } from '@/pages/PurchaseOrderFormPage';
import { PurchaseOrdersPage } from '@/pages/PurchaseOrdersPage';
import { ReorderPage } from '@/pages/ReorderPage';
import { ReportsPage } from '@/pages/ReportsPage';
import { ResetPasswordPage } from '@/pages/ResetPasswordPage';
import { SaleDetailPage } from '@/pages/SaleDetailPage';
import { SalesPage } from '@/pages/SalesPage';
import { SettingsPage } from '@/pages/SettingsPage';
import { StaffPage } from '@/pages/StaffPage';
import { StockCountPage } from '@/pages/StockCountPage';
import { StockCountsPage } from '@/pages/StockCountsPage';
import { StockOverviewPage } from '@/pages/StockOverviewPage';
import { SupplierDetailPage } from '@/pages/SupplierDetailPage';
import { SupplierPaymentsPage } from '@/pages/SupplierPaymentsPage';
import { SuppliersPage } from '@/pages/SuppliersPage';
import { TransfersPage } from '@/pages/TransfersPage';
import { VoidItemsPage } from '@/pages/VoidItemsPage';
import { WriteOffDetailPage } from '@/pages/WriteOffDetailPage';
import { WriteOffsPage } from '@/pages/WriteOffsPage';

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<PublicOnlyRoute />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      </Route>

      {/* Reachable signed in or out: the link arrives by email. */}
      <Route path="/reset-password" element={<ResetPasswordPage />} />

      <Route element={<ProtectedRoute />}>
        <Route element={<OfflineSync />}>
          <Route element={<RoleRoute permission="sell" />}>
            <Route element={<PosLayout />}>
              <Route path="/pos" element={<PosPage />} />
            </Route>
          </Route>

          <Route element={<AppLayout />}>
            <Route index element={<DashboardPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/sales" element={<SalesPage />} />
            <Route path="/sales/:saleId" element={<SaleDetailPage />} />
            <Route path="/customers" element={<CustomersPage />} />
            <Route path="/customers/:customerId" element={<CustomerDetailPage />} />
            <Route path="/inventory/write-offs" element={<WriteOffsPage />} />
            <Route path="/inventory/write-offs/:writeOffId" element={<WriteOffDetailPage />} />

            <Route element={<RoleRoute permission="reports" />}>
              <Route path="/reports" element={<ReportsPage />} />
              <Route path="/reorder" element={<ReorderPage />} />
              <Route path="/inventory/stock" element={<StockOverviewPage />} />
              <Route path="/inventory/stock/:productId" element={<ProductReportPage />} />
            </Route>
            {/* Management reviews the counts, so it always gets in. */}
            <Route element={<RoleRoute access={['reports']} />}>
              <Route path="/cash-counts" element={<CashCountsPage />} />
              <Route path="/delivery-charges" element={<DeliveryChargesPage />} />
              <Route path="/void-items" element={<VoidItemsPage />} />
            </Route>
            {env.onlineStoreEnabled && (
              <Route
                element={<RoleRoute roles={['super_admin', 'manager']} permission="onlineOrders" />}
              >
                <Route path="/online-orders" element={<OnlineOrdersPage />} />
              </Route>
            )}
            <Route element={<RoleRoute access={PAGE_ACCESS.products} />}>
              <Route path="/products" element={<ProductsPage />} />
            </Route>
            <Route element={<RoleRoute permission="catalog" />}>
              <Route path="/products/price-change" element={<PriceChangePage />} />
            </Route>
            <Route element={<RoleRoute access={PAGE_ACCESS.categories} />}>
              <Route path="/categories" element={<CategoriesPage />} />
            </Route>
            <Route element={<RoleRoute access={PAGE_ACCESS.transfers} />}>
              <Route path="/inventory/transfers" element={<TransfersPage />} />
            </Route>
            <Route element={<RoleRoute access={PAGE_ACCESS.stock} />}>
              <Route path="/inventory/movements" element={<MovementsPage />} />
              <Route path="/inventory/expiry" element={<ExpiryPage />} />
              <Route path="/inventory/counts" element={<StockCountsPage />} />
              <Route path="/inventory/counts/:countId" element={<StockCountPage />} />
              <Route path="/inventory/conversions" element={<ConversionsPage />} />
              <Route path="/inventory/processing" element={<ProcessingPage />} />
              <Route path="/inventory/processing/:processingId" element={<ProcessingDetailPage />} />
            </Route>
            <Route element={<RoleRoute access={PAGE_ACCESS.purchaseOrders} />}>
              <Route path="/purchase-orders" element={<PurchaseOrdersPage />} />
              <Route path="/purchase-orders/:purchaseOrderId" element={<PurchaseOrderDetailPage />} />
            </Route>
            <Route element={<RoleRoute access={PAGE_ACCESS.autoOrders} />}>
              <Route path="/purchase-orders/auto" element={<AutoOrdersPage />} />
            </Route>
            <Route element={<RoleRoute permission="purchaseOrders" />}>
              <Route path="/purchase-orders/new" element={<PurchaseOrderFormPage />} />
              <Route
                path="/purchase-orders/:purchaseOrderId/edit"
                element={<PurchaseOrderFormPage />}
              />
            </Route>
            <Route element={<RoleRoute access={PAGE_ACCESS.suppliers} />}>
              <Route path="/suppliers" element={<SuppliersPage />} />
              <Route path="/suppliers/:supplierId" element={<SupplierDetailPage />} />
            </Route>
            <Route element={<RoleRoute access={PAGE_ACCESS.accounts} />}>
              <Route path="/finance" element={<FinancePage />} />
              <Route path="/finance/accounts" element={<MoneyAccountsPage />} />
              <Route path="/finance/accounts/:accountId" element={<MoneyAccountPage />} />
              <Route path="/finance/expenses/:expenseId?" element={<ExpensesPage />} />
            </Route>
            <Route element={<RoleRoute access={PAGE_ACCESS.supplierPayments} />}>
              <Route path="/finance/payments" element={<SupplierPaymentsPage />} />
            </Route>

            <Route element={<RoleRoute roles={['super_admin']} />}>
              <Route path="/staff" element={<StaffPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/audit-log" element={<AuditLogPage />} />
            </Route>
          </Route>
        </Route>
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
