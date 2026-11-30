import type { CollectionConfig, Where } from "payload";

import { ROLE_OPTIONS } from "@/domain/roles";

// ---------------------------------------------------------------------
// Memberships (join table: user <-> caregroup with role)
// ---------------------------------------------------------------------
// A Membership defines:
// - which users belong to which caregroups
// - what role they have inside that caregroup (admin/family/professional/patient)
//   - admin: full management inside the caregroup
//   - family: can collaborate inside the caregroup
//   - professional: access is limited to medical content by each collection (MVP)
//   - patient: read-only access to caregroup content (cases/tasks/attachments), can use messages
export const Memberships: CollectionConfig = {
    slug: "memberships",
    // Garantit unicité user <==> caregroup. 
    indexes: [
        {
            fields: ["user", "careGroup"],
            unique: true,
        },
    ],
    access: {
        create: async ({ req, data }) => {
            if (!req.user) return false;

            const isInvitationAcceptance =
                req.context?.invitationAcceptance === true;
            const isCareGroupBootstrap =
                req.context?.careGroupBootstrap === true;

            if (!isInvitationAcceptance && !isCareGroupBootstrap) return false;

            const andConditions: Where[] = [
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
            ];

            if (data?.careGroup) {
                andConditions.push({
                    careGroup: {
                        equals: data.careGroup,
                    },
                });
            }

            const adminMemberships = await req.payload.find({
                collection: "memberships",
                depth: 0,
                limit: 1,
                pagination: false,
                where: {
                    and: andConditions,
                },
            });

            return adminMemberships.docs.length > 0;
        },
        read: async ({ req }) => {
            if (!req.user) return false;

            // Members can read all memberships within their caregroups.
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

            // Empty filter so the collection remains visible in the admin nav.
            if (!careGroupIDs.length) {
                return {
                    careGroup: {
                        in: [],
                    },
                };
            }

            return {
                careGroup: {
                    in: careGroupIDs,
                },
            };
        },
        update: async ({ req }) => {
            if (!req.user) return false;

            // Only admins can update memberships (e.g. change role / remove someone).
            const adminMemberships = await req.payload.find({
                collection: "memberships",
                depth: 0,
                limit: 100,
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

            const careGroupIDs = adminMemberships.docs
                .map((m) => m.careGroup)
                .filter(Boolean);

            if (!careGroupIDs.length) return false;

            return {
                careGroup: {
                    in: careGroupIDs,
                },
            };
        },
        delete: async ({ req }) => {
            if (!req.user) return false;

            // Only admins can delete memberships.
            const adminMemberships = await req.payload.find({
                collection: "memberships",
                depth: 0,
                limit: 100,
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

            const careGroupIDs = adminMemberships.docs
                .map((m) => m.careGroup)
                .filter(Boolean);

            if (!careGroupIDs.length) return false;

            return {
                careGroup: {
                    in: careGroupIDs,
                },
            };
        },
    },
    hooks: {
        // La création d'un Membership n'est possible que :
        // - via le service d'acceptation d'invitation (invitationAcceptance)
        // - via le bootstrap à la création d'un CareGroup (careGroupBootstrap)
        // Ce hook s'exécute même lorsque l'access control est contourné
        // (overrideAccess: true), contrairement à access.create.
        beforeValidate: [
            async ({ req, operation }) => {
                if (operation !== "create") return;

                const isInvitationAcceptance =
                    req.context?.invitationAcceptance === true;
                const isCareGroupBootstrap =
                    req.context?.careGroupBootstrap === true;

                if (!isInvitationAcceptance && !isCareGroupBootstrap) {
                    throw new Error(
                        "La création d'un Membership est réservée au flux d'invitation.",
                    );
                }
            },
        ],
    },
    fields: [
        {
            name: "careGroup",
            type: "relationship",
            relationTo: "caregroups",
            required: true,
        },
        {
            name: "user",
            type: "relationship",
            relationTo: "users",
            required: true,
        },
        {
            name: "role",
            type: "select",
            required: true,
            options: [...ROLE_OPTIONS],
        },
    ],
};
