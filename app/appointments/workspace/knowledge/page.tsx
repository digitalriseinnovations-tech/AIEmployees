export default function KnowledgePlaceholderPage() {
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center gap-3 rounded-xl border border-dashed border-zinc-300 bg-white px-8 py-16 text-center">
      <span className="rounded-full bg-zinc-100 px-3 py-1 text-xs font-medium text-zinc-500">Planned, not built yet</span>
      <h1 className="text-lg font-semibold text-zinc-900">Website AI knowledge</h1>
      <p className="text-sm text-zinc-500">
        This will let your AI receptionist read your own website and answer visitor questions about
        your business, services and policies. It has not been built in Appointment AI yet, and is not
        connected to any other product.
      </p>
    </div>
  );
}
