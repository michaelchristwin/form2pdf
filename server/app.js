import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { generateReference, isValidReference } from "../shared/form-spec.js";
import { validateForm } from "../shared/validation.js";
import { renderPdf } from "./pdf.js";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const publicDir = path.join(projectRoot, "public");
const sharedDir = path.join(projectRoot, "shared");

/**
 * Base URL the PDF renderer uses to load the shared stylesheet and fonts.
 * Defaults to this process's own loopback listener rather than the request's
 * Host header, so a spoofed Host can never steer the renderer at another host.
 */
function publicBaseUrl(req) {
  const configured = process.env.PUBLIC_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");

  let host = req.socket.localAddress || "127.0.0.1";
  if (host.startsWith("::ffff:")) host = host.slice(7);
  if (host === "::") host = "::1";
  const formattedHost = host.includes(":") ? `[${host}]` : host;
  return `http://${formattedHost}:${req.socket.localPort}`;
}

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "same-origin");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    // The PDF renderer composes its page from about:blank, so the browser
    // fetches the shared font files cross-origin. Fonts are public assets.
    if (req.path.startsWith("/fonts/"))
      res.setHeader("Access-Control-Allow-Origin", "*");
    next();
  });

  app.use(express.json({ limit: "32kb" }));

  app.get("/healthz", (req, res) => {
    res.json({ status: "ok" });
  });

  app.post("/api/pdf", async (req, res) => {
    const body = req.body;
    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      !body.data ||
      typeof body.data !== "object" ||
      Array.isArray(body.data)
    ) {
      return res.status(400).json({
        error: "INVALID_REQUEST",
        message:
          "Send a JSON object with a data property containing the form values.",
      });
    }

    const validation = validateForm(body.data);
    if (!validation.valid) {
      return res.status(422).json({
        error: "VALIDATION_ERROR",
        message:
          "Some fields need your attention before the PDF can be generated.",
        errors: validation.errors,
      });
    }

    const reference = isValidReference(body.reference)
      ? body.reference
      : generateReference();

    let pdf;
    try {
      pdf = await renderPdf({
        data: validation.data,
        reference,
        baseUrl: publicBaseUrl(req),
      });
    } catch (error) {
      console.error("[form2pdf] PDF generation failed:", error);
      return res.status(500).json({
        error: "PDF_GENERATION_FAILED",
        message:
          "The PDF could not be generated. Please try again in a moment.",
      });
    }

    const filename = `expense-reimbursement-${reference}.pdf`;
    res.status(200);
    res.set({
      "Content-Type": "application/pdf",
      "Content-Length": String(pdf.length),
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    });
    return res.end(pdf);
  });

  app.use("/api", (req, res) => {
    res
      .status(404)
      .json({ error: "NOT_FOUND", message: "That API route does not exist." });
  });

  // Shared ESM modules (form spec, validation, document template) are served
  // to the browser exactly as the server imports them.
  app.use("/shared", express.static(sharedDir, { etag: true, maxAge: 0 }));
  app.use(express.static(publicDir, { etag: true, maxAge: 0 }));

  app.use((req, res) => {
    res.status(404).type("text/plain").send("Not found");
  });

  // Central error handler: malformed JSON, oversized payloads, etc.
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);

    if (error?.type === "entity.too.large") {
      return res
        .status(413)
        .json({
          error: "PAYLOAD_TOO_LARGE",
          message: "The request payload is too large.",
        });
    }
    if (error instanceof SyntaxError && "body" in error) {
      return res
        .status(400)
        .json({
          error: "INVALID_JSON",
          message: "The request body must be valid JSON.",
        });
    }

    console.error("[form2pdf] Unexpected server error:", error);
    return res
      .status(500)
      .json({
        error: "INTERNAL_ERROR",
        message: "Something went wrong on the server.",
      });
  });

  return app;
}
