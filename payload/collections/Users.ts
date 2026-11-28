import type { CollectionConfig } from "payload";

// ---------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------
// Auth-enabled user collection.
// Payload uses this for login sessions/cookies and admin access.
export const Users: CollectionConfig = {
    slug: "users",
    admin: {
        useAsTitle: "email",
    },
    auth: {
        maxLoginAttempts: 5,
        lockTime: 10 * 60 * 1000,
    },
    endpoints: [
        {
            path: "/lookup-by-email",
            method: "post",
            handler: async (req) => {
                if (!req.user) {
                    return Response.json({ message: "Non authentifié." }, { status: 401 });
                }

                // Réservé aux admins de CareGroup
                const adminMemberships = await req.payload.find({
                    collection: "memberships",
                    depth: 0,
                    limit: 1,
                    pagination: false,
                    where: {
                        and: [
                            { user: { equals: req.user.id } },
                            { role: { equals: "admin" } },
                        ],
                    },
                });
                if (!adminMemberships.docs.length) {
                    return Response.json({ message: "Accès refusé." }, { status: 403 });
                }

                const body = (await req.json?.().catch(() => ({}))) as { email?: string };
                const email = body.email?.trim().toLowerCase();
                if (!email) {
                    return Response.json({ message: "Email requis." }, { status: 400 });
                }

                const found = await req.payload.find({
                    collection: "users",
                    depth: 0,
                    limit: 1,
                    pagination: false,
                    where: { email: { equals: email } },
                });

                // Réponse minimale : existence + id, pas de name/email supplémentaire
                return Response.json({ exists: found.docs.length > 0, id: found.docs[0]?.id });
            },
        },
    ],
    access: {
        create: async ({ req }) => {
            if (!req.user) return false;

            const adminMemberships = await req.payload.find({
                collection: "memberships",
                depth: 0,
                limit: 1,
                pagination: false,
                where: {
                    and: [
                        {
                            user: {
                                equals: req.user.id,
                            },
                        },
                        {
                            role: {
                                equals: "admin",
                            },
                        },
                    ],
                },
            });

            return adminMemberships.docs.length > 0;
        },
        read: async ({ req }) => {
            if (!req.user) return false;

            const myMemberships = await req.payload.find({
                collection: "memberships",
                depth: 0,
                limit: 100,
                pagination: false,
                where: {
                    user: {
                        equals: req.user.id,
                    },
                },
            });

            const careGroupIDs = myMemberships.docs
                .map((m) => m.careGroup)
                .filter(Boolean);

            if (!careGroupIDs.length) {
                return {
                    id: {
                        equals: req.user.id,
                    },
                };
            }

            const membershipsInMyCareGroups = await req.payload.find({
                collection: "memberships",
                depth: 0,
                limit: 1000,
                pagination: false,
                where: {
                    careGroup: {
                        in: careGroupIDs,
                    },
                },
            });

            const userIDs = Array.from(
                new Set(
                    membershipsInMyCareGroups.docs
                        .map((m) => m.user)
                        .filter(Boolean),
                ),
            );

            return {
                id: {
                    in: userIDs,
                },
            };
        },
        update: ({ req }) => {
            if (!req.user) return false;
            return {
                id: {
                    equals: req.user.id,
                },
            };
        },
        delete: () => false,
    },
    fields: [
        {
            name: "name",
            type: "text",
            required: true,
        },
    ],
};
