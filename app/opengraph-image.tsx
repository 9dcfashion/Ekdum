import { ImageResponse } from "next/og";
import { BRAND_COLORS, logoSvg } from "@/components/brand-paths";

export const alt = "Sethly: business, made simple. GST billing, stock and daily sales for Indian shops and cafés, on any phone.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const LOGO = `data:image/svg+xml;utf8,${encodeURIComponent(logoSvg("light"))}`;

const FEATURES = ["GST bills in seconds", "Stock that updates itself", "Today's sales on your phone"];

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: BRAND_COLORS.navy,
          color: "#ffffff",
          padding: 72,
        }}
      >
        <img src={LOGO} alt="" width={300} height={76} />
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", flexDirection: "column", fontSize: 92, fontWeight: 800, lineHeight: 1.04 }}>
            <span>Business,</span>
            <span style={{ color: BRAND_COLORS.orange }}>made simple.</span>
          </div>
          <div style={{ display: "flex", marginTop: 36, gap: 16 }}>
            {FEATURES.map((feature) => (
              <div
                key={feature}
                style={{
                  display: "flex",
                  alignItems: "center",
                  padding: "12px 22px",
                  borderRadius: 999,
                  background: "rgba(255,255,255,0.1)",
                  fontSize: 26,
                }}
              >
                <div style={{ display: "flex", width: 12, height: 12, borderRadius: 4, background: BRAND_COLORS.teal, marginRight: 12 }} />
                {feature}
              </div>
            ))}
          </div>
        </div>
        <div style={{ display: "flex", fontSize: 24, color: "rgba(255,255,255,0.7)" }}>
          Billing, stock and orders for Indian shops and cafés. Free while in beta.
        </div>
      </div>
    ),
    { ...size },
  );
}
