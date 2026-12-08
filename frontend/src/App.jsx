import { Route, Routes } from 'react-router';
import { AppLayout } from '@/components/layout/AppLayout';
import { MANAGEMENT_ROLES } from '@/features/auth/roles';
import { ProtectedRoute, PublicOnlyRoute, RoleRoute } from '@/features/auth/route-guards';
import { OfflineSync } from '@/features/offline/OfflineSync';
import { PosLayout } from '@/features/pos/PosLayout';
import { AuditLogPage } from '@/pages/AuditLogPage';
import { CategoriesPage } from '@/pages/CategoriesPage';
import { ConversionsPage } from '@/pages/ConversionsPage';
import { CustomerDetailPage } from '@/pages/CustomerDetailPage';
import { CustomersPage } from '@/pages/CustomersPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { ExpiryPage } from '@/pages/ExpiryPage';
import { ForgotPasswordPage } from '@/pages/ForgotPasswordPage';
import { LoginPage } from '@/pages/LoginPage';
import { MovementsPage } from '@/pages/MovementsPage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { PosPage } from '@/pages/PosPage';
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
import { SuppliersPage } from '@/pages/SuppliersPage';
import { TransfersPage } from '@/pages/TransfersPage';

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

            <Route element={<RoleRoute roles={MANAGEMENT_ROLES} />}>
              <Route element={<RoleRoute permission="reports" />}>
                <Route path="/reports" element={<ReportsPage />} />
                <Route path="/reorder" element={<ReorderPage />} />
                <Route path="/inventory/stock" element={<StockOverviewPage />} />
                <Route path="/inventory/stock/:productId" element={<ProductReportPage />} />
              </Route>
              <Route path="/products" element={<ProductsPage />} />
              <Route path="/categories" element={<CategoriesPage />} />
              <Route path="/inventory/transfers" element={<TransfersPage />} />
              <Route path="/inventory/movements" element={<MovementsPage />} />
              <Route path="/inventory/expiry" element={<ExpiryPage />} />
              <Route path="/inventory/counts" element={<StockCountsPage />} />
              <Route path="/inventory/counts/:countId" element={<StockCountPage />} />
              <Route path="/inventory/conversions" element={<ConversionsPage />} />
              <Route path="/purchase-orders" element={<PurchaseOrdersPage />} />
              <Route path="/purchase-orders/:purchaseOrderId" element={<PurchaseOrderDetailPage />} />
              <Route element={<RoleRoute permission="purchaseOrders" />}>
                <Route path="/purchase-orders/new" element={<PurchaseOrderFormPage />} />
                <Route
                  path="/purchase-orders/:purchaseOrderId/edit"
                  element={<PurchaseOrderFormPage />}
                />
              </Route>
              <Route path="/suppliers" element={<SuppliersPage />} />
              <Route path="/suppliers/:supplierId" element={<SupplierDetailPage />} />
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
