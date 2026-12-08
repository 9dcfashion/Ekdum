import { describe, expect, it } from "vitest";
import { menuDescription, menuTitle, restaurantJsonLd } from "./seo";
import type { PublicDish, PublicMenu } from "./types";

function dish(name: string, over: Partial<PublicDish> = {}): PublicDish {
  return {
    id: name,
    name,
    description: null,
    food_type: "veg",
    image_url: null,
    price_paise: 10000,
    from_price_paise: 10000,
    price_includes_tax: true,
    gst_rate: 5,
    has_sizes: false,
    sizes: [],
    add_on_group_ids: [],
    sold_out: false,
    ...over,
  };
}

const menu: Pick<PublicMenu, "business" | "outlet" | "categories"> = {
  business: { name: "Brew & Bun", logo_url: "https://cdn.test/logo.png", brand_color: "#191D3D", gst_scheme: "regular" },
  outlet: {
    slug: "brew-and-bun",
    name: "Main Cafe",
    address_line1: "12 Lake Road",
    address_line2: "Fatehpura",
    city: "Udaipur",
    pincode: "313001",
    phone: "+91 98290 12345",
    fssai_number: null,
    service_charge_percent: 0,
    qr_ordering: "off",
    online_ordering: false,
    google_review_url: null,
  },
  categories: [{ id: "c", key: "c", name: "Coffee", dishes: [dish("Latte"), dish("Mocha")] }],
};

describe("menu SEO text", () => {
  it("titles and describes the menu", () => {
    expect(menuTitle(menu)).toBe("Brew & Bun menu");
    expect(menuDescription(menu)).toBe("Menu of Brew & Bun, Fatehpura, Udaipur: 2 dishes with prices. Veg and non-veg marked.");
    expect(menuDescription({ ...menu, categories: [] })).toBe("Menu of Brew & Bun, Fatehpura, Udaipur.");
    const unmarked = { ...menu, categories: [{ id: null, key: "other", name: "Menu", dishes: [dish("Water", { food_type: null })] }] };
    expect(menuDescription(unmarked)).toBe("Menu of Brew & Bun, Fatehpura, Udaipur: 1 dish with prices.");
  });

  it("describes the restaurant for search engines", () => {
    expect(restaurantJsonLd(menu, "https://sethly.in/m/brew-and-bun")).toEqual({
      "@context": "https://schema.org",
      "@type": "Restaurant",
      name: "Brew & Bun",
      url: "https://sethly.in/m/brew-and-bun",
      hasMenu: "https://sethly.in/m/brew-and-bun",
      logo: "https://cdn.test/logo.png",
      image: "https://cdn.test/logo.png",
      telephone: "+919829012345",
      address: {
        "@type": "PostalAddress",
        streetAddress: "12 Lake Road, Fatehpura",
        addressLocality: "Udaipur",
        postalCode: "313001",
        addressCountry: "IN",
      },
    });
    const bare = restaurantJsonLd(
      { ...menu, business: { ...menu.business, logo_url: null }, outlet: { ...menu.outlet, address_line1: null, address_line2: null, city: null, pincode: null, phone: null } },
      "https://sethly.in/m/brew-and-bun",
    );
    expect(bare).not.toHaveProperty("address");
    expect(bare).not.toHaveProperty("telephone");
    expect(bare).not.toHaveProperty("logo");
  });
});
