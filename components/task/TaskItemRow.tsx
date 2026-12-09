"use client";

import Link from "next/link";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
 
import DotsMenu, { DotsMenuItem } from "@/components/ui/DotsMenu";

type Urgency = "low" | "high";

type Props = {
    taskID: string;
    title: string;
    createdAtLabel?: string;
    careGroupId?: string;
    caseId?: string;
    urgency?: Urgency;
    dueDate?: string;
    assignedTo?: string;
    canDelete?: boolean;
};

const urgencyConfig = {
    low: {
        label: "Peut attendre",
        color: "bg-green-500",
        next: "high" as const,
    },
    high: { label: "Très urgent", color: "bg-red-500", next: "low" as const },
};

export default function TaskItemRow({
    taskID,
    title,
    dueDate,
    careGroupId,
    caseId,
    urgency = "low",
    assignedTo,
    canDelete = false,
}: Props) {

    const config = urgencyConfig[urgency];
    const router = useRouter();
    const [pending, startTransition] = useTransition();

    // Build the task detail URL based on available context
    const taskHref =
        careGroupId && caseId
            ? `/app/caregroup/${careGroupId}/case/${caseId}/task/${taskID}`
            : `/app/tasks/${taskID}`;

    function handleDelete () {
        const ok = window.confirm("Êtes-vous sûr de vouloir supprimer cette tâche ?");
        if (!ok) return;
        startTransition(async () => {
            const res = await fetch(`/api/tasks/${encodeURIComponent(taskID)}`, {
                method: "DELETE",
            });
            if (!res.ok) {
                 const text = await res.text().catch(() => "");
                 throw new Error(text || "Failed to delete task");
            };
            router.refresh();
        });
    }
        
    return (
        <div className="mb-2 flex items-start gap-2 rounded-2xl border border-border bg-card px-3 py-2 text-sm">
            <Link href={taskHref} className="block min-w-0 flex-1">
                <div className="flex items-start justify-between gap-3">
                    <div className="min-w-full flex-1">
                        <div className="flex items-center gap-2">
                            <div
                                className={`h-3 w-3 rounded-full ${config.color}`}
                                title={config.label}
                            />
                            <div className="font-medium">{title}</div>
                        </div>

                        <div className="text-xs text-muted">
                            {dueDate && (() => {
                                const due = new Date(dueDate);
                                const isLate = due < new Date();
                                const label = due.toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" });
                                return (
                                    <div className="flex items-center justify-between gap-1 text-xs text-muted w-full">
                                        <span>Échéance : {label}</span>
                                        {isLate && (
                                            <span className="rounded bg-red-100 px-1 py-0.5 text-xs font-semibold text-red-600">
                                                En retard
                                            </span>
                                        )}
                                    </div>
                                );
                            })()}
                        </div>

                        {assignedTo && (
                            <div className="text-xs text-muted">
                                Assigné à : {assignedTo}
                            </div>
                        )}
                    </div>
                </div>
            </Link>
            {canDelete ? (
                <DotsMenu>
                    <DotsMenuItem danger onClick={handleDelete}>
                        {pending ? "Suppression…" : "Supprimer"}
                    </DotsMenuItem>
                </DotsMenu>
            ) : null}
        </div>
    );
}
