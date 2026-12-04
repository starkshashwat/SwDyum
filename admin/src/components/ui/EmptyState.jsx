export default function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="bg-white border border-[#e1ebe4] rounded-2xl p-10 text-center flex flex-col items-center justify-center">
      {Icon && (
        <div className="w-12 h-12 rounded-2xl bg-[#eaf3ee] text-[#0a5a32] border border-[#d1e4d8] flex items-center justify-center mb-3.5">
          <Icon className="w-6 h-6" />
        </div>
      )}
      <h3 className="text-base font-semibold text-[#112018]">{title}</h3>
      {description && (
        <p className="text-sm text-[#52645a] mt-1 max-w-md">{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
