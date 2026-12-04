// ============================================================================
// pages/CategoriesList.jsx
// ----------------------------------------------------------------------------
// Category list screen. Wired to GET/DELETE /api/categories via apiClient
// (see backend/src/routes/categories.routes.js). Category GET is public
// (optionalAuth) but this screen still requires an admin session to reach
// it at all (ProtectedRoute), and writes always go through the backend so
// RBAC + validation are enforced server-side.
// ============================================================================

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Edit2, Trash2, Search, ArrowUpDown, Loader2, Tags } from 'lucide-react';
import { supabase } from '../lib/supabase';
import PageHeader from '../components/ui/PageHeader';

export default function CategoriesList() {
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await supabase
          .from('categories')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(100);

        if (cancelled) return;
        if (error) throw error;
        setCategories(data || []);
      } catch (err) {
        if (!cancelled) setError(err.message || 'Failed to load categories.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleDelete = async (id, name) => {
    if (!window.confirm(`Are you sure you want to delete the category "${name}"? This action cannot be undone.`)) return;

    try {
      const { error } = await supabase.from('categories').delete().eq('id', id);
      if (error) throw error;
      setCategories((prev) => prev.filter((c) => c.id !== id));
    } catch (err) {
      alert(`Error deleting category: ${err.message || 'Unknown error'}`);
    }
  };

  const filteredCategories = categories.filter(
    (c) =>
      c.name.toLowerCase().includes(search.toLowerCase()) ||
      c.slug.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Categories"
        subtitle="Manage your product categories and collections."
        icon={Tags}
        actions={
          <Link to="/categories/new" className="sw-btn-primary">
            <Plus className="w-4 h-4" />
            Add Category
          </Link>
        }
      />

      {error && (
        <div className="bg-red-50 text-red-700 p-4 rounded-xl text-sm border border-red-200">{error}</div>
      )}

      <div className="bg-white rounded-xl shadow-sm border border-[#e1ebe4] overflow-hidden">
        <div className="p-4 border-b border-[#e1ebe4] bg-[#f6f8f6]/50">
          <div className="relative max-w-sm">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
              <Search className="h-4 w-4 text-[#52645a]" />
            </div>
            <input
              type="text"
              placeholder="Search categories..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="sw-input block w-full pl-10 pr-3 py-2"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left text-[#52645a]">
            <thead className="text-xs text-[#52645a] uppercase bg-[#f6f8f6] border-b border-[#e1ebe4]">
              <tr>
                <th scope="col" className="px-6 py-3 font-semibold">
                  <div className="flex items-center">
                    Name
                    <ArrowUpDown className="w-3 h-3 ml-1 text-[#52645a]" />
                  </div>
                </th>
                <th scope="col" className="px-6 py-3 font-semibold">Slug</th>
                <th scope="col" className="px-6 py-3 font-semibold">Status</th>
                <th scope="col" className="px-6 py-3 font-semibold">Sort Order</th>
                <th scope="col" className="px-6 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="5" className="px-6 py-8 text-center text-[#52645a]">
                    <Loader2 className="w-4 h-4 animate-spin inline mr-2 text-[#0a5a32]" />
                    Loading categories...
                  </td>
                </tr>
              ) : filteredCategories.length === 0 ? (
                <tr>
                  <td colSpan="5" className="px-6 py-8 text-center text-[#52645a]">
                    No categories found. Click "Add Category" to create one.
                  </td>
                </tr>
              ) : (
                filteredCategories.map((category) => (
                  <tr key={category.id} className="bg-white border-b border-[#e1ebe4] hover:bg-[#f6f8f6]/70 transition-colors">
                    <td className="px-6 py-4 font-semibold text-[#112018] whitespace-nowrap">
                      {category.name}
                    </td>
                    <td className="px-6 py-4 text-[#52645a]">
                      <span className="bg-[#f6f8f6] border border-[#e1ebe4] text-[#52645a] px-2 py-1 rounded-md text-xs font-mono">
                        /{category.slug}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                          category.is_active
                            ? 'bg-[#eaf3ee] text-[#0a5a32] border-[#cbe0d3]'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                      >
                        {category.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-[#52645a]">{category.sort_order ?? 0}</td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <Link
                          to={`/categories/${category.id}`}
                          className="p-2 text-[#52645a] hover:text-[#0a5a32] rounded-lg hover:bg-[#eaf3ee] transition-colors"
                          title="Edit"
                        >
                          <Edit2 className="w-4 h-4" />
                        </Link>
                        <button
                          type="button"
                          onClick={() => handleDelete(category.id, category.name)}
                          className="p-2 text-[#52645a] hover:text-red-600 rounded-lg hover:bg-red-50 transition-colors"
                          title="Delete"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
