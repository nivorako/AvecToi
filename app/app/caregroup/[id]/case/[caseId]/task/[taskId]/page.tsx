import type { Role } from "@/domain/roles";
import { requireUser } from "@/lib/requireUser";

import { notFound } from "next/navigation";

import TaskDescriptionEditor from "@/components/task/TaskDescriptionEditor";
import { payloadREST } from "@/lib/payloadRest";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { TaskAttachmentsUploader } from "@/components/task/TaskAttachmentsUploader";
import AddTaskAttachmentPanel from "@/components/task/AddTaskAttachmentPanel";
import { TaskAttachmentRow } from "@/components/task/TaskAttachmentRow";
import TaskMetadataBar from "@/components/task/TaskMetadataBar";

import { isCaseType } from "@/domain/caseTypes";

type CaseDoc = {
    id: string;
    title?: string;
    type?: string;
    status?: "active" | "archived";
    description?: string;
    careGroup?: string | { id: string; name?: string }; 
};

type Membership = {
    id: string;
    role?: Role;
    user?: string | { id: string; name?: string };
    careGroup?: string;
};

type Task = {
    id: string;
    title: string;
    careGroup?: string | { id: string };
    description: string;
    status: string;
    createdAt: string;
    updatedAt: string;
    dueDate?: string;
    case?: string | { id: string; title: string };
    assignedTo?: string | { id: string; name?: string; title: string };
    urgency?: "low" | "high";
    subtasks?: Array<{ id: string; title: string; completed: boolean }>;
};

type TaskAttachment = {
    id: string;
    url: string;
    filename: string;
    displayName?: string;
    description?: string;
    mimeType: string;
    visibility?: string;
    filesize: number;
    createdAt: string;
    updatedAt: string;
};

export default async function TaskPage({
    params,
}: {
    params: Promise<{ id: string; caseId: string; taskId: string }>;
}) {

    const { caseId, taskId } = await params;
    const user = await requireUser();
    // Récupérer tasks pour obtenir le careGroupId
    const tasks = await payloadREST<{ docs: Task[] }>(
        `/api/tasks?where[id][equals]=${encodeURIComponent(taskId)}&limit=1&depth=2&populate=case`,
    );
    const task = tasks.docs[0];

    const taskCaseID = 
        typeof task?.case === "string"
            ? task.case
            : task?.case?.id;

    // Vérifier que la task appartient bien au caseId passé en paramètre
    if (!taskCaseID || taskCaseID !== caseId) {
        notFound();
    }

    // Extraire le careGroupId (peut être une string ou un objet avec id)
    const careGroupId =
        typeof task?.careGroup === "string"
            ? task.careGroup
            : task?.careGroup?.id;
    if (!careGroupId) {
        return <div>Task not found or not associated with a caregroup</div>;
    }
   
    // récupérer task-attachments
    const taskAttachments = await payloadREST<{ docs: TaskAttachment[] }>(
        `/api/task-attachments?where[task][equals]=${encodeURIComponent(taskId)}&limit=50&depth=0`,
    );

    // Case data (depth=1 to populate relationships like careGroup).
    const caseDoc = await payloadREST<CaseDoc>(`/api/cases/${taskCaseID}?depth=1`);

    // Check if case is archived
    const isArchived = caseDoc?.status === "archived";

    // Used to render a "Retour caregroup" link when available.
    const careGroupID =
        typeof caseDoc?.careGroup === "string"
            ? caseDoc.careGroup
            : caseDoc?.careGroup?.id;

    // Membership is optional here (case might not have a caregroup populated in edge cases).
    const membership = careGroupID
        ? await payloadREST<{ docs: Membership[] }>(
              `/api/memberships?where[user][equals]=${encodeURIComponent(user.id)}&where[careGroup][equals]=${encodeURIComponent(careGroupID)}&limit=1&depth=0`,
          ).then((r) => r.docs[0])
        : undefined;

    const role = membership?.role;

    const normalizedCaseType = isCaseType(caseDoc?.type)
    ? caseDoc.type
    : undefined;

    // Check if user can create task
    const canCreateTask =
        !isArchived &&
        (
            role === "admin" ||
            role === "family" ||
            (role === "professional" && normalizedCaseType === "medical")
        );     

    const canUpdateCase = canCreateTask;

    const canMarkPatientVisible = role === "admin" || role === "family";

    return (

        <>

            {/* Résumé de la page */}
            <div className="rounded-2xl bg-primary/10 p-4 flex flex-col gap-3 mb-4">
                <div className="flex items-center justify-between">
                    <h1 className="text-2xl font-bold text-primary">{task.title ?? "Dossier"}</h1>
                </div>
                
                <div className="flex flex-col flex-wrap gap-2 text-sm">

                    {/* Assigné à */}
                    {task.assignedTo && (
                        <span className="text-muted">
                            Assigné à :{" "}
                            <strong>
                                {typeof task.assignedTo === "object"
                                    ? task.assignedTo.name ?? task.assignedTo.id
                                    : task.assignedTo}
                            </strong>
                        </span>
                    )}

                    {/* Échéance */}
                    {task.dueDate && (() => {
                        const due = new Date(task.dueDate);
                        const isLate = due < new Date() && task.status !== "done";
                        const label = due.toLocaleDateString("fr-FR", {
                            day: "2-digit", month: "long", year: "numeric",
                        });
                        return (
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-muted">Échéance : <strong>{label}</strong></span>
                                {isLate && (
                                    <span className="rounded-full bg-red-100 px-3 py-1 text-xs font-semibold text-red-600">
                                        En retard
                                    </span>
                                )}
                            </div>
                        );
                    })()}

                </div>

            </div>

            <TaskMetadataBar
                taskID={taskId}
                initialUrgency={task?.urgency}
                initialStatus={task?.status as "todo" | "in_progress" | "done"}
                initialSubTasks={task?.subtasks || []}
                readOnly={isArchived}
            />
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">

                <Card>
                    <CardHeader title="Description" />
                    <CardContent>
                        <TaskDescriptionEditor
                            taskID={taskId}
                            initialDescription={task.description}
                            canEdit={canUpdateCase}
                        />
                    </CardContent>
                </Card>
                
                <Card>
                    <CardHeader title="Mediathèque" />
                    <CardContent>
                        <div className="mt-4 flex flex-col gap-2">
                            {/* Each row is a Client Component to support the inline menu (rename/delete).
                                We trigger mutations through Next API routes because Server Components cannot
                                pass event handlers to Client Components. */}
                            {taskAttachments.docs.length ? (
                                taskAttachments.docs.map((a) => (
                                    <TaskAttachmentRow
                                        key={a.id}
                                        attachmentID={a.id}
                                        href={`/api/task-attachments/${encodeURIComponent(a.id)}/file`}
                                        label={
                                            a.displayName ?? a.filename ?? a.id
                                        }
                                        description={a.description}
                                        canManage={canUpdateCase}
                                        canMarkPatientVisible={canMarkPatientVisible}
                                        visibility={a.visibility}
                                    />
                                ))
                            ) : (
                                <div className="text-sm text-muted">
                                    Aucun document.
                                </div>
                            )}
                        </div>

                        {/* Attachments management is restricted to admin/family in the UI.
                                Payload ACL also enforces write permissions server-side.
                                Patients are read-only and cannot add documents. */}
                        {canUpdateCase ? (
                            <AddTaskAttachmentPanel canAdd={true}>
                                <TaskAttachmentsUploader
                                    taskID={taskId}
                                    canMarkPatientVisible={canMarkPatientVisible}
                                />
                            </AddTaskAttachmentPanel>
                        ) : (
                            <div className="mt-4 text-sm text-muted">
                                Tu n’as pas les droits pour ajouter des
                                documents.
                            </div>
                        )}
                    </CardContent>
                </Card>
            </div>
        </>
    );
}
