import { Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import AdminLayout from './components/AdminLayout';
import ProtectedRoute from './components/ProtectedRoute';
import CategoriesList from './pages/CategoriesList';
import CategoryEditor from './pages/CategoryEditor';
import ProductsList from './pages/ProductsList';
import ProductEditor from './pages/ProductEditor';
import InventoryList from './pages/InventoryList';
import OrdersManager from './pages/OrdersManager';
import OrderRedirect from './pages/OrderRedirect';
import CustomersList from './pages/CustomersList';
import CustomerDetails from './pages/CustomerDetails';
import ReviewsList from './pages/ReviewsList';
import CouponsList from './pages/CouponsList';
import Inbox from './pages/Inbox';
import InvoicesList from './pages/InvoicesList';
import WorkflowsHub from './pages/WorkflowsHub';
import CampaignsHub from './pages/CampaignsHub';
import TemplatesHub from './pages/TemplatesHub';
import ShippingHub from './pages/ShippingHub';
import SettingsHub from './pages/SettingsHub';
import AutomationEditor from './pages/AutomationEditor';
import './index.css';

function App() {
  return (
    <>
      <Toaster
        position="top-right"
        toastOptions={{
          style: {
            border: '1px solid #e1ebe4',
            color: '#112018',
            background: '#ffffff',
            fontSize: '0.875rem',
          },
          success: {
            iconTheme: {
              primary: '#0a5a32',
              secondary: '#ffffff',
            },
          },
        }}
      />
      <Routes>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/login" element={<Login />} />

        {/* Protected Admin Routes — ProtectedRoute verifies the backend
            session (GET /api/auth/session) and role before AdminLayout ever
            renders any nested page. */}
        <Route
          element={
            <ProtectedRoute>
              <AdminLayout />
            </ProtectedRoute>
          }
        >
          <Route path="/dashboard" element={<Dashboard />} />

          {/* Categories */}
          <Route path="/categories" element={<CategoriesList />} />
          <Route path="/categories/:id" element={<CategoryEditor />} />

          {/* Products */}
          <Route path="/products" element={<ProductsList />} />
          <Route path="/products/:id" element={<ProductEditor />} />

          {/* Inventory */}
          <Route path="/inventory" element={<InventoryList />} />

          {/* Orders — master-detail split view */}
          <Route path="/orders" element={<OrdersManager />} />
          <Route path="/orders/:id" element={<OrderRedirect />} />

          {/* Invoices */}
          <Route path="/invoices" element={<InvoicesList />} />

          {/* Commerce & Promotions */}
          <Route path="/coupons" element={<CouponsList />} />

          {/* Customers */}
          <Route path="/customers" element={<CustomersList />} />
          <Route path="/customers/:id" element={<CustomerDetails />} />

          {/* Reviews */}
          <Route path="/reviews" element={<ReviewsList />} />

          {/* CRM & Marketing Automation */}
          <Route path="/inbox" element={<Inbox />} />
          <Route path="/workflows" element={<WorkflowsHub />} />
          <Route path="/campaigns" element={<CampaignsHub />} />
          <Route path="/templates" element={<TemplatesHub />} />
          <Route path="/automations/:id" element={<AutomationEditor />} />

          {/* Shipping & Settings Hubs */}
          <Route path="/shipping" element={<ShippingHub />} />
          <Route path="/settings" element={<SettingsHub />} />

          {/* Legacy route redirects */}
          <Route path="/notifications" element={<Navigate to="/workflows" replace />} />
          <Route path="/automations" element={<Navigate to="/workflows" replace />} />
          <Route path="/notification-settings" element={<Navigate to="/settings?tab=alerts" replace />} />
          <Route path="/whatsapp-templates" element={<Navigate to="/templates?channel=whatsapp" replace />} />
          <Route path="/email-templates" element={<Navigate to="/templates?channel=email" replace />} />
          <Route path="/shipping-settings" element={<Navigate to="/shipping?tab=settings" replace />} />
          <Route path="/shipping-reports" element={<Navigate to="/shipping?tab=reports" replace />} />
          <Route path="/account-deletion" element={<Navigate to="/settings?tab=deletions" replace />} />
        </Route>
      </Routes>
    </>
  );
}

export default App;
