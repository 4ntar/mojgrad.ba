import { z } from "zod";
import type { AppDeps } from "../../app.ts";
import { defineRoute } from "../../core/http/define-route.ts";

const MetaResponse = z
  .strictObject({
    data: z.strictObject({
      apiVersion: z.literal("1"),
      demoMode: z.boolean().meta({ description: "Demo deployment: the content is simulated (flagged is_demo in the database). The interface shows no demo labels (ARCHITECTURE ADR 031)." }),
      mailEnabled: z.boolean().meta({ description: "E-mail verification and password reset are available." }),
      googleSignIn: z.boolean().meta({ description: "\"Nastavi s Google-om\" is available (Google client configured)." }),
      airQuality: z.boolean().meta({ description: "City air quality (WAQI) is on: a token is configured." }),
      devMailbox: z
        .url()
        .nullable()
        .meta({ description: "Development server only: the local Mailpit inbox, where every e-mail goes instead of real inboxes. Null elsewhere." }),
    }),
  })
  .meta({ id: "MetaResponse" });

export function metaRoutes(deps: AppDeps) {
  return [
    defineRoute({
      method: "get",
      path: "/meta",
      summary: "Platform metadata used by the web app at startup",
      tags: ["Meta"],
      auth: "public",
      responses: { 200: { description: "Platform metadata", schema: MetaResponse } },
      handler: async ({ res }) => {
        res.setHeader("Cache-Control", "public, max-age=300");
        return {
          body: {
            data: {
              apiVersion: "1" as const,
              demoMode: deps.config.DEMO_MODE,
              mailEnabled: deps.config.mailEnabled,
              googleSignIn: deps.config.googleEnabled,
              airQuality: deps.config.airQualityEnabled,
              devMailbox: deps.config.devMailboxUrl,
            },
          },
        };
      },
    }),
  ];
}
