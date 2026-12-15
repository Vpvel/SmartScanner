/**
 * Button — primary action control with variants and loading state.
 * Process: map variant to Tailwind classes and disable while busy.
 */
export default function Button({
  children,
  variant = "primary",
  size = "md",
  is_loading = false,
  is_disabled = false,
  class_name = "",
  type = "button",
  onClick,
  icon: IconComponent = null,
}) {
  // Variant class map for enterprise actions
  const variant_class_map = {
    primary: "bg-blue-600 text-white hover:bg-blue-700 shadow-sm",
    secondary: "bg-white text-slate-700 border border-slate-300 hover:bg-slate-50",
    danger: "bg-rose-600 text-white hover:bg-rose-700",
    success: "bg-emerald-600 text-white hover:bg-emerald-700",
    ghost: "bg-transparent text-slate-600 hover:bg-slate-100",
  };

  // Size class map for compact toolbars vs primary CTAs
  const size_class_map = {
    sm: "px-3 py-1.5 text-xs",
    md: "px-4 py-2 text-sm",
    lg: "px-5 py-2.5 text-sm",
  };

  return (
    <button
      type={type}
      onClick={onClick}
      disabled={is_disabled || is_loading}
      className={`inline-flex items-center justify-center gap-2 rounded-xl font-medium transition disabled:cursor-not-allowed disabled:opacity-60 ${variant_class_map[variant]} ${size_class_map[size]} ${class_name}`}
    >
      {is_loading ? (
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
      ) : IconComponent ? (
        <IconComponent size={16} />
      ) : null}
      {children}
    </button>
  );
}
