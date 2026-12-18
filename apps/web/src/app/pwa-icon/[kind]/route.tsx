import { ImageResponse } from "next/og";

export const dynamic = "force-static";

const KINDS = {
  "192": { size: 192, pad: 0.14, radius: 0.22 },
  "512": { size: 512, pad: 0.14, radius: 0.22 },
  // Maskable icons are cropped by the phone, so the mark sits inside the safe middle 60%.
  maskable: { size: 512, pad: 0.26, radius: 0 },
  apple: { size: 180, pad: 0.14, radius: 0 },
} as const;

export function generateStaticParams() {
  return Object.keys(KINDS).map((kind) => ({ kind }));
}

/** The app icon: the "O." mark on the brand's dark tile, drawn at build time. */
export async function GET(_req: Request, ctx: { params: Promise<{ kind: string }> }) {
  const { kind } = await ctx.params;
  const spec = KINDS[kind as keyof typeof KINDS];
  if (!spec) return new Response("Not found", { status: 404 });
  const { size, pad, radius } = spec;
  const mark = Math.round(size * (1 - pad * 2) * 0.78);
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "#18181b",
        borderRadius: Math.round(size * radius),
        color: "#fafafa",
        fontSize: mark,
        fontWeight: 800,
        letterSpacing: -mark * 0.04,
      }}
    >
      O<span style={{ color: "#a995f7" }}>.</span>
    </div>,
    { width: size, height: size },
  );
}
