"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import Button from "@/components/ui/Button/Button";
import { UPLOAD_ACCEPT_ATTRIBUTE } from "@/lib/uploads";

export function TaskAttachmentsUploader({
    taskID,
    canMarkPatientVisible = false,
}: {
    taskID: string;
    canMarkPatientVisible?: boolean;
}) {
    const router = useRouter();
    const [file, setFile] = useState<File | null>(null);
    const [description, setDescription] = useState<string>("");
    const [visibleToPatient, setVisibleToPatient] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
        e.preventDefault();
        if (!file) return;

        setSubmitting(true);
        setError(null);

        const body = new FormData();
        body.set("task", taskID);
        body.set("description", description);
        if (canMarkPatientVisible) {
            body.set("visibility", visibleToPatient ? "patient" : "shared");
        }
        body.set("file", file);

        try {
            const res = await fetch(
                // Uploads are multipart. We go through a Next.js API route so the server can attach
                // Authorization from the HttpOnly `avectoi-token` cookie.
                `/api/task-attachments/upload?task=${encodeURIComponent(taskID)}`,
                {
                    method: "POST",
                    body,
                },
            );

            if (!res.ok) {
                const contentType = res.headers.get("content-type") ?? "";
                if (contentType.includes("application/json")) {
                    const json = (await res.json().catch(() => null)) as
                        | { errors?: Array<{ message?: string }> }
                        | { message?: string }
                        | null;

                    const msg =
                        (json && "errors" in json && Array.isArray(json.errors)
                            ? json.errors
                                  .map((e) => e?.message)
                                  .filter(Boolean)
                                  .join("\n")
                            : (json as { message?: string } | null)?.message) ??
                        "Upload failed";

                    throw new Error(`${res.status} ${msg}`);
                }

                const text = await res.text().catch(() => "");
                throw new Error(`${res.status} ${text || "Upload failed"}`);
            }

            setFile(null);
            setDescription("");
            setVisibleToPatient(false);
            router.refresh();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Upload failed");
        } finally {
            setSubmitting(false);
        }
    }

    return (
        <form onSubmit={onSubmit} className="mt-4 flex flex-col gap-2">
            <input
                type="file"
                name="file"
                className="input"
                accept={UPLOAD_ACCEPT_ATTRIBUTE}
                required
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
            <textarea
                name="description"
                className="input min-h-20"
                placeholder="Description (optionnel)"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
            />
            {canMarkPatientVisible ? (
                <label className="flex items-center gap-2 text-sm">
                    <input
                        type="checkbox"
                        name="visibility"
                        checked={visibleToPatient}
                        onChange={(e) => setVisibleToPatient(e.target.checked)}
                    />
                    Visible par le patient
                </label>
            ) : null}
            {error ? <div className="text-sm text-red-600">{error}</div> : null}
            <Button type="submit" variant="secondary" size="md" disabled={submitting} className="self-center">
                {submitting ? "Ajout..." : "Ajouter un document"}
            </Button>
        </form>
    );
}
