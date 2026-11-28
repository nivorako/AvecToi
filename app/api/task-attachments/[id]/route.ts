import { cookies } from "next/headers";
import { getPayload } from "payload";

import config from "@/payload.config";

export const runtime = "nodejs";

function getOriginFromRequestURL(requestURL: string): string {
    return new URL(requestURL).origin;
}

type PayloadMeResponse = {
    user?: { id: string } | null;
};

async function getUserIDFromTokenWithOrigin(args: {
    token: string;
    origin: string;
}): Promise<string | null> {
    const meRes = await fetch(`${args.origin}/api/users/me`, {
        headers: {
            Authorization: `JWT ${args.token}`,
        },
        cache: "no-store",
    });

    if (!meRes.ok) return null;

    const me = (await meRes.json()) as PayloadMeResponse;
    return me.user?.id ?? null;
}

async function canManageAttachment(args: {
    token: string;
    attachmentID: string;
    origin: string;
}): Promise<
    | {
          ok: true;
          payload: Awaited<ReturnType<typeof getPayload>>;
          role?: string;
      }
    | { ok: false; status: number; message: string }
> {
    // These endpoints are called from a Client Component (menu actions). We can't use Server
    // Actions here without passing event handlers across the server/client boundary.
    const userID = await getUserIDFromTokenWithOrigin({
        token: args.token,
        origin: args.origin,
    });
    if (!userID) return { ok: false, status: 401, message: "Unauthorized" };

    const payload = await getPayload({ config });

    const attachment = (await payload.findByID({
        collection: "task-attachments",
        id: args.attachmentID,
        depth: 0,
        overrideAccess: true,
        disableTransaction: true,
    } as unknown as Parameters<
        Awaited<ReturnType<typeof getPayload>>["findByID"]
    >[0])) as { careGroup?: unknown; taskType?: unknown;  task?: unknown; };

    // Retrieve the related task
    const taskID =
        typeof attachment.task === "string" ||
        typeof attachment.task === "number"
            ? attachment.task
            : (attachment.task as { id?: string | number } | undefined)?.id;

    if (!taskID) {
        return { ok: false, status: 400, message: "Invalid task" };
    }

    const relatedTask = await payload.findByID({
        collection: "tasks",
        id: taskID,
        depth: 0,
        overrideAccess: true,
        disableTransaction: true,
    } as unknown as Parameters<
        Awaited<ReturnType<typeof getPayload>>["findByID"]
    >[0]);

    // Retrieve the related case
    const caseID =
        typeof relatedTask.case === "string" ||
        typeof relatedTask.case === "number"
            ? relatedTask.case
            : (relatedTask.case as { id?: string | number } | undefined)?.id;

    if (!caseID) {
        return { ok: false, status: 400, message: "Invalid case" };
    }

    const relatedCase = await payload.findByID({
        collection: "cases",
        id: caseID,
        depth: 0,
        overrideAccess: true,
        disableTransaction: true,
    } as unknown as Parameters<
        Awaited<ReturnType<typeof getPayload>>["findByID"]
    >[0]);

    if (relatedCase.status !== "active") {
        return {
            ok: false,
            status: 403,
            message: "Un dossier archivé est en lecture seule.",
        };
    }

    const careGroupID =
        typeof attachment?.careGroup === "string" ||
        typeof attachment?.careGroup === "number"
            ? attachment.careGroup
            : (attachment?.careGroup as { id?: string | number } | undefined)
                  ?.id;

    if (!careGroupID) {
        return { ok: false, status: 400, message: "Invalid attachment" };
    }

    const membership = await payload.find({
        collection: "memberships",
        depth: 0,
        limit: 1,
        pagination: false,
        where: {
            and: [
                { user: { equals: userID } },
                { careGroup: { equals: careGroupID } },
            ],
        },
        overrideAccess: true,
        disableTransaction: true,
    } as unknown as Parameters<
        Awaited<ReturnType<typeof getPayload>>["find"]
    >[0]);

    const role = (membership.docs[0] as { role?: string } | undefined)?.role;

    const canManage =
        role === "admin" ||
        role === "family" ||
        (role === "professional" && relatedCase.type === "medical");

    if (!canManage) {
        return { ok: false, status: 403, message: "Forbidden" };
    }

    // Local API with `disableTransaction: true` helps avoid transaction errors seen on some
    // local Mongo setups during write operations.
    return { ok: true, payload, role };
}

export async function PATCH(
    req: Request,
    { params }: { params: Promise<{ id: string }> },
) {
    const token = (await cookies()).get("avectoi-token")?.value;
    if (!token) return new Response("Unauthorized", { status: 401 });

    const { id } = await params;

    const origin = getOriginFromRequestURL(req.url);

    const auth = await canManageAttachment({
        token,
        attachmentID: id,
        origin,
    });
    if (!auth.ok) return new Response(auth.message, { status: auth.status });

    const json = (await req.json().catch(() => null)) as {
        displayName?: unknown;
        visibility?: unknown;
    } | null;

    const data: { displayName?: string; visibility?: string } = {};

    if (typeof json?.displayName === "string") {
        data.displayName = json.displayName.trim();
    }

    if (json?.visibility !== undefined) {
        if (
            typeof json.visibility !== "string" ||
            !["shared", "patient", "internal"].includes(json.visibility)
        ) {
            return new Response("Invalid visibility", { status: 400 });
        }
        if (auth.role !== "admin" && auth.role !== "family") {
            return Response.json(
                {
                    message:
                        "Seuls admin/family peuvent modifier la visibilité patient.",
                },
                { status: 403 },
            );
        }
        data.visibility = json.visibility;
    }

    if (Object.keys(data).length === 0) {
        return new Response("Nothing to update", { status: 400 });
    }

    try {
        const updated = await auth.payload.update({
            collection: "task-attachments",
            id,
            data,
            overrideAccess: true,
            disableTransaction: true,
        } as unknown as Parameters<
            Awaited<ReturnType<typeof getPayload>>["update"]
        >[0]);

        return Response.json(updated);
    } catch (err) {
        console.error("task-attachments.patch.error", { id, err });
        const errorMessage = err instanceof Error ? err.message : String(err);
        const errorName = err instanceof Error ? err.name : "UnknownError";
        return Response.json(
            {
                error: "Failed to update attachment",
                id,
                errorName,
                errorMessage,
            },
            { status: 500 },
        );
    }
}

export async function DELETE(
    req: Request,
    { params }: { params: Promise<{ id: string }> },
) {
    const token = (await cookies()).get("avectoi-token")?.value;
    if (!token) return new Response("Unauthorized", { status: 401 });

    const { id } = await params;

    const origin = getOriginFromRequestURL(req.url);

    const auth = await canManageAttachment({
        token,
        attachmentID: id,
        origin,
    });
    if (!auth.ok) return new Response(auth.message, { status: auth.status });

    try {
        const deleted = await auth.payload.delete({
            collection: "task-attachments",
            id,
            overrideAccess: true,
            disableTransaction: true,
        } as unknown as Parameters<
            Awaited<ReturnType<typeof getPayload>>["delete"]
        >[0]);

        return Response.json(deleted);
    } catch (err) {
        console.error("task-attachments.delete.error", { id, err });
        const errorMessage = err instanceof Error ? err.message : String(err);
        const errorName = err instanceof Error ? err.name : "UnknownError";

        if (errorName === "ErrorDeletingFile") {
            try {
                const collections = auth.payload.db
                    .collections as unknown as Record<
                    string,
                    {
                        collection?: { collectionName?: string };
                        deleteOne?: (filter: { _id: string }) => Promise<{
                            deletedCount?: number;
                        }>;
                    }
                >;

                const model =
                    collections["task-attachments"] ??
                    Object.values(collections).find(
                        (m) =>
                            m?.collection?.collectionName ===
                                "task-attachments" ||
                            m?.collection?.collectionName ===
                                "task-attachments" + "s",
                    );

                const res = await model?.deleteOne?.({ _id: id });
                if ((res?.deletedCount ?? 0) > 0) {
                    return Response.json({
                        id,
                        deleted: true,
                        fileDeleted: false,
                    });
                }
            } catch (fallbackErr) {
                console.error("task-attachments.delete.fallback_error", {
                    id,
                    fallbackErr,
                });
            }
        }

        return Response.json(
            {
                error: "Failed to delete attachment",
                id,
                errorName,
                errorMessage,
            },
            { status: 500 },
        );
    }
}
