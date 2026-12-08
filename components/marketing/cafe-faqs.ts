import type { FaqItem } from "./ui";

/*
 * Questions café and QSR owners ask. Shown on the home page (next to the shop
 * questions) and on /restaurants, so the answers can never drift apart.
 * Only describe what the product does today; anything planned says "coming".
 */
export const CAFE_FAQS: readonly FaqItem[] = [
  {
    q: "Do guests need an app to use the QR menu?",
    a: "No. Each table gets its own QR code, and it opens your menu in the phone's browser, on any phone, old or new. Guests see veg marks, sizes, add-ons and what's sold out. If you switch on ordering from the QR, you also choose whether staff accept each order first or it goes straight to the kitchen.",
  },
  {
    q: "How does the kitchen screen work?",
    a: "Open it on any tablet or TV with a browser. Each station, such as the coffee bar or the grill, sees its own items, and a dish with no station shows on every screen. Tickets that wait too long turn orange, and you choose after how many minutes. The cook taps a dish when it's ready, and the captain and the pickup screen see it straight away.",
  },
  {
    q: "Does it work when the internet drops?",
    a: "The billing counter does, just like in a shop: bills are saved on the device and sync when the connection is back. Table orders, KOTs, the kitchen screen and the QR menu need internet. When it drops they show a clear offline message instead of guessing, and you can keep billing at the counter.",
  },
  {
    q: "Which GST rate does Sethly use for my café?",
    a: "New dishes start at 5% GST (restaurant service, SAC 996331), with prices that include tax. That is the usual rate for a standalone café or restaurant, but a restaurant inside a hotel and some other cases can be taxed differently, so please confirm the rate with your CA. You can change it for any dish, and packed goods you sell off the shelf keep their own rates.",
  },
  {
    q: "Is my FSSAI licence number printed on bills?",
    a: "Yes. Add your 14-digit FSSAI licence number once, for the business or for each outlet, and it prints on your bills: the printed bill, the PDF and the bill link. A bill printed while the counter is offline doesn't show it yet.",
  },
  {
    q: "Do I have to add a service charge?",
    a: "No. Service charge is off unless you switch it on. If you do, it applies only to dine-in, shows as its own line on the bill, and staff can remove it in one tap. Under the government's 2022 consumer guidelines it must stay the guest's choice: it can't be compulsory, and guests should know they may say no. Please check the current rules with your CA before you switch it on.",
  },
];
