"use client";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body
        style={{
          fontFamily:
            "ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, sans-serif",
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          margin: 0,
          padding: "2rem",
          background: "#fafafa",
          color: "#111",
        }}
      >
        <div
          style={{
            maxWidth: 480,
            width: "100%",
            background: "white",
            border: "1px solid #e5e5e5",
            borderRadius: 8,
            padding: "1.5rem",
            boxShadow: "0 1px 2px rgba(0,0,0,0.04)",
          }}
        >
          <h1 style={{ margin: "0 0 0.5rem", fontSize: 18, fontWeight: 600 }}>
            Something went wrong
          </h1>
          <p style={{ margin: "0 0 1rem", color: "#555", fontSize: 14 }}>
            A critical error occurred. Please try reloading the app.
          </p>
          {error.digest && (
            <p
              style={{
                margin: "0 0 1rem",
                color: "#888",
                fontSize: 12,
                fontFamily:
                  "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
              }}
            >
              Reference: {error.digest}
            </p>
          )}
          <button
            onClick={reset}
            style={{
              border: "1px solid #111",
              background: "#111",
              color: "white",
              padding: "0.5rem 1rem",
              borderRadius: 6,
              fontSize: 14,
              cursor: "pointer",
            }}
          >
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
