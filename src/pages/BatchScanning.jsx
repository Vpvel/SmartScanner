/**
 * BatchScanning — sequential multi-page batch queue for flatbed scanners.
 * Process: queue documents without templates/categories, scan pages one-by-one
 * via the bridge, then run dynamic OCR on each completed item.
 */
import { useState } from "react";
import { Layers, Play, Plus, Trash2 } from "lucide-react";
import PageHeader from "../components/common/PageHeader";
import Button from "../components/common/Button";
import StatusBadge from "../components/common/StatusBadge";
import { DOCUMENT_CATEGORIES, get_category_meta } from "../constants/documentCategories";
import { initiate_scan } from "../services/scannerService";
import { save_document } from "../services/documentService";
import { process_document_ocr } from "../services/ocrService";
import { useAppContext } from "../context/AppContext";
import { create_opaque_id, logError } from "../utils/common";
import { prepare_pages_for_storage } from "../utils/imageHelpers";

export default function BatchScanning() {
  const { show_toast } = useAppContext();
  const [batch_items, set_batch_items] = useState([]);
  const [is_running, set_is_running] = useState(false);
  const [new_title, set_new_title] = useState("");
  const [new_category_key, set_new_category_key] = useState("material_inwards");
  const [target_pages, set_target_pages] = useState(1);

  /**
   * Add a new item to the batch queue with target D-drive category folder.
   */
  const handle_add_batch_item = () => {
    if (!new_title.trim()) {
      show_toast("Enter a document title for the batch item", "error");
      return;
    }
    const category_meta = get_category_meta(new_category_key);
    set_batch_items((previous_list) => [
      ...previous_list,
      {
        batch_id: create_opaque_id("BATCH"),
        document_title: new_title,
        category_key: category_meta.category_key,
        category_name: category_meta.category_name,
        folder_name: category_meta.folder_name,
        department_name: category_meta.default_department,
        target_pages: Number(target_pages) || 1,
        scanned_pages: 0,
        processing_status: "draft",
        pages: [],
      },
    ]);
    set_new_title("");
    show_toast("Batch item queued", "success");
  };

  /**
   * Run the entire batch: scan each page sequentially, save, then OCR.
   */
  const handle_run_batch = async () => {
    if (batch_items.length === 0) {
      show_toast("Add at least one batch item", "error");
      return;
    }
    set_is_running(true);
    try {
      const updated_items = [];
      for (const batch_item of batch_items) {
        let working_item = { ...batch_item, processing_status: "scanned", pages: [] };
        for (let page_number = 0; page_number < working_item.target_pages; page_number += 1) {
          show_toast(`Place page ${page_number + 1} of ${working_item.document_title}`, "info");
          const scan_result = await initiate_scan({
            device_name: "Canon CanoScan LiDE 300",
            resolution_dpi: 300,
            color_mode: "Color",
            paper_size: "A4",
            image_format: "JPEG",
          });
          working_item = {
            ...working_item,
            pages: [...working_item.pages, scan_result],
            scanned_pages: page_number + 1,
          };
          set_batch_items((previous_list) =>
            previous_list.map((item) => (item.batch_id === working_item.batch_id ? working_item : item))
          );
        }

        const prepared_pages = await prepare_pages_for_storage(working_item.pages);
        const saved_document = await save_document({
          document_title: working_item.document_title,
          category_key: working_item.category_key,
          category_name: working_item.category_name,
          folder_name: working_item.folder_name,
          entry_source: "scan",
          department_name: working_item.department_name,
          page_count: prepared_pages.length,
          pages: prepared_pages,
          processing_status: "scanned",
        });

        await process_document_ocr(saved_document.document_id);
        working_item = {
          ...working_item,
          pages: prepared_pages,
          processing_status: "pending_validation",
          saved_document_id: saved_document.document_id,
        };
        updated_items.push(working_item);
        set_batch_items((previous_list) =>
          previous_list.map((item) => (item.batch_id === working_item.batch_id ? working_item : item))
        );
      }
      set_batch_items(updated_items);
      show_toast("Batch scanning and OCR completed", "success");
    } catch (error_data) {
      logError("Batch run failed", { error_message: error_data.message });
      show_toast("Batch processing failed", "error");
    } finally {
      set_is_running(false);
    }
  };

  return (
    <div>
      <PageHeader
        title_text="Batch Scanning"
        subtitle_text="Queue documents for sequential LiDE 300 scanning with dynamic OCR"
        actions_slot={
          <Button icon={Play} is_loading={is_running} onClick={handle_run_batch}>
            Run Batch
          </Button>
        }
      />

      <div className="grid gap-6 xl:grid-cols-3">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold text-slate-800">
            <Plus size={16} /> Add to Batch
          </h2>
          <label className="mb-1 block text-xs font-medium text-slate-500">Document title</label>
          <input
            className="mb-3 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            value={new_title}
            onChange={(event) => set_new_title(event.target.value)}
            placeholder="e.g. Supplier invoice pack"
          />
          <label className="mb-1 block text-xs font-medium text-slate-500">Category / Folder</label>
          <select
            className="mb-3 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            value={new_category_key}
            onChange={(event) => set_new_category_key(event.target.value)}
          >
            {DOCUMENT_CATEGORIES.map((category_item) => (
              <option key={category_item.category_key} value={category_item.category_key}>
                {category_item.category_name}
              </option>
            ))}
          </select>
          <label className="mb-1 block text-xs font-medium text-slate-500">Pages to scan</label>
          <input
            type="number"
            min={1}
            max={20}
            className="mb-4 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            value={target_pages}
            onChange={(event) => set_target_pages(event.target.value)}
          />
          <Button class_name="w-full" icon={Plus} onClick={handle_add_batch_item}>
            Queue Document
          </Button>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-2">
          <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold text-slate-800">
            <Layers size={16} /> Batch Queue ({batch_items.length})
          </h2>
          {batch_items.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-10 text-center text-sm text-slate-500">
              No documents queued yet. Add items on the left, then run the batch.
            </p>
          ) : (
            <div className="space-y-3">
              {batch_items.map((batch_item) => (
                <div
                  key={batch_item.batch_id}
                  className="flex flex-col gap-3 rounded-xl border border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <p className="font-medium text-slate-800">{batch_item.document_title}</p>
                    <p className="text-sm text-slate-500">
                      {batch_item.category_name} · {batch_item.scanned_pages}/{batch_item.target_pages} pages
                    </p>
                    <div className="mt-2">
                      <StatusBadge status_key={batch_item.processing_status} />
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={Trash2}
                    is_disabled={is_running}
                    onClick={() =>
                      set_batch_items((previous_list) =>
                        previous_list.filter((item) => item.batch_id !== batch_item.batch_id)
                      )
                    }
                  >
                    Remove
                  </Button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
