import { ImageResponse } from "next/og";
import { BRAND_COLORS, logoSvg } from "@/components/brand-paths";

export const alt =
  "Sethly for cafés and quick-service restaurants: counter and table orders, a kitchen screen and a live QR menu, on one panel.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const LOGO = `data:image/svg+xml;utf8,${encodeURIComponent(logoSvg("light"))}`;

const FEATURES = ["Table & counter orders", "Kitchen screen", "Live QR menu"];

export default function RestaurantsOpengraphImage() {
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
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <img src={LOGO} alt="" width={300} height={76} />
          <div
            style={{
              display: "flex",
              padding: "10px 22px",
              borderRadius: 999,
              background: BRAND_COLORS.orange,
              color: BRAND_COLORS.navy,
              fontSize: 26,
              fontWeight: 700,
            }}
          >
            For cafés &amp; QSR
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", flexDirection: "column", fontSize: 92, fontWeight: 800, lineHeight: 1.04 }}>
            <span>Run your café</span>
            <span style={{ color: BRAND_COLORS.orange }}>from one panel.</span>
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
          Bills on WhatsApp, your guest list and reward points. Free while in beta.
        </div>
      </div>
    ),
    { ...size },
  );
}
