// ============================================================================
// components/ProtectedRoute.jsx
// ----------------------------------------------------------------------------
// Route guard rendered around <AdminLayout /> in App.jsx. Ensures every
// admin page is only reachable by a caller whose session has been verified
// against the backend's GET /api/auth/session (via AuthContext), and whose
// profile.role is 'Admin' or 'Editor'.
// ============================================================================

import { Navigate } from 'react-router-dom';
import { Leaf } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function ProtectedRoute({ children }) {
  const { status, role } = useAuth();

  if (status === 'checking') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f6f8f6]">
        <div className="flex flex-col items-center gap-3">
          <div className="relative flex items-center justify-center">
            <div className="w-11 h-11 rounded-2xl bg-[#eaf3ee] border border-[#cbe0d3] flex items-center justify-center text-[#0a5a32]">
              <Leaf className="w-5 h-5" />
            </div>
            <div className="absolute -inset-1 border-2 border-[#e1ebe4] border-t-[#0a5a32] rounded-2xl animate-spin" />
          </div>
          <p className="text-sm font-medium text-[#52645a]">Verifying Swadyum OS session…</p>
        </div>
      </div>
    );
  }

  if (status !== 'authenticated') {
    return <Navigate to="/login" replace />;
  }

  const roleLower = (role || '').toLowerCase();
  const isAdminCapable = !!role && (roleLower.includes('admin') || roleLower.includes('editor'));
  if (!isAdminCapable) {
    return <Navigate to="/login" replace />;
  }

  return children;
}
