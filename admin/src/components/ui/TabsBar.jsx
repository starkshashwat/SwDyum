export default function TabsBar({ tabs = [], activeTab, onChange }) {
  return (
    <div className="border-b border-[#e1ebe4] overflow-x-auto">
      <nav className="flex items-center gap-1 min-w-max" aria-label="Section tabs">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChange(tab.id)}
              className={`group relative inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-t-lg transition-colors whitespace-nowrap border-b-2 ${
                active
                  ? 'border-[#0a5a32] text-[#0a5a32] bg-[#eaf3ee]/50'
                  : 'border-transparent text-[#52645a] hover:text-[#112018] hover:bg-[#f0f5f1]/70'
              }`}
            >
              {Icon && (
                <Icon
                  className={`w-4 h-4 ${
                    active ? 'text-[#0a5a32]' : 'text-[#6c7f74] group-hover:text-[#112018]'
                  }`}
                />
              )}
              <span>{tab.label}</span>
              {tab.badge !== undefined && tab.badge !== null && (
                <span
                  className={`px-2 py-0.5 text-xs font-bold rounded-full ${
                    active
                      ? 'bg-[#0a5a32] text-white'
                      : 'bg-[#eaf3ee] text-[#0a5a32]'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
