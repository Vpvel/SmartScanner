/**
 * AttachmentPicker — optional photo / DC / invoice / slip upload for manual workflows.
 * Process: accept image files, convert to base64 page objects via FileReader,
 * show compact thumbnails, and let operators remove before saving to D: drive.
 */
import { Paperclip, Trash2 } from "lucide-react";
import { file_to_page_object } from "../../constants/manualWorkflows";

export default function AttachmentPicker({
  label_text = "Attach photo / document (optional)",
  pages = [],
  on_change,
  on_error,
}) {
  const handle_file_select = async (event) => {
    const file_list = Array.from(event.target.files || []);
    event.target.value = "";
    if (file_list.length === 0) {
      return;
    }
    try {
      const converted_pages = [];
      for (const file_item of file_list) {
        if (file_item.size > 12 * 1024 * 1024) {
          throw new Error(`${file_item.name} is larger than 12 MB`);
        }
        const page_obj = await file_to_page_object(file_item);
        converted_pages.push(page_obj);
      }
      on_change([...pages, ...converted_pages]);
    } catch (error_data) {
      if (typeof on_error === "function") {
        on_error(error_data.message || "Unable to read attachment");
      }
    }
  };

  const handle_remove = (page_id) => {
    on_change(pages.filter((item) => item.page_id !== page_id));
  };

  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-600">{label_text}</span>
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
          <Paperclip size={13} />
          Choose Image(s)
          <input
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={handle_file_select}
          />
        </label>
      </div>

      {pages.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {pages.map((page_item, index_number) => (
            <div
              key={page_item.page_id || index_number}
              className="relative h-20 w-20 overflow-hidden rounded-lg border border-slate-200 bg-white"
            >
              <img
                src={page_item.image_url}
                alt={`Attachment ${index_number + 1}`}
                className="h-full w-full object-cover"
              />
              <button
                type="button"
                className="absolute right-1 top-1 rounded-full bg-slate-900/75 p-1 text-white hover:bg-rose-600"
                title="Remove attachment"
                onClick={() => handle_remove(page_item.page_id)}
              >
                <Trash2 size={11} />
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-1.5 text-[11px] text-slate-400">
          Optional — images are saved inside the document folder on D: drive (e.g. page_1.jpg).
        </p>
      )}
    </div>
  );
}
