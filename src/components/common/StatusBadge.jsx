/**
 * StatusBadge — colored pill for document processing states.
 * Process: map a status key through status_style_map and render a label.
 */
import { status_style_map } from "../../utils/common";

export default function StatusBadge({ status_key }) {
  // Fall back to draft styling when an unknown status arrives
  const style_data = status_style_map[status_key] || status_style_map.draft;

  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${style_data.badge_class}`}
    >
      {style_data.label_text}
    </span>
  );
}
