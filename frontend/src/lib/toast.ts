import { toast } from "@/components/ui/toast";

/** Show an error notification instead of an inline form error. */
export function notifyError(message: string, title = "Something went wrong"): void {
  toast.add({ type: "error", title, description: message });
}

/** Show a short informational notification. */
export function notifyInfo(message: string, title = "Notice"): void {
  toast.add({ type: "info", title, description: message });
}

/** Show a success notification. */
export function notifySuccess(message: string, title = "Success"): void {
  toast.add({ type: "success", title, description: message });
}
