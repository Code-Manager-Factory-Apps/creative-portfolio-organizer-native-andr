import "./style.css";
import { CONTRACT_VERSION, type FixtureRoundTrip, invokeCommand } from "./contracts";

const app = document.querySelector<HTMLElement>("#app");
if (!app) throw new Error("Application root is missing");

function node<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

const shell = node("section", "shell");
const header = node("header", "topbar");
const mark = node("span", "mark", "P");
mark.setAttribute("aria-hidden", "true");
header.append(mark, node("span", "", "Portfolio Studio"), node("span", "offline", "On this device"));
const welcome = node("div", "welcome");
welcome.append(node("p", "eyebrow", "A home for the work you make"));
const title = node("h1", "");
title.append(document.createTextNode("Make room for"), document.createElement("br"));
title.append(node("em", "", "your best work."));
welcome.append(title, node("p", "intro", "Bring poems, images, recordings and experiments together into a portfolio that feels like you."));
const actions = node("div", "actions");
const addButton = node("button", "primary", "Add work ↗");
addButton.disabled = true;
addButton.title = "Import is coming in a later slice";
const checkButton = node("button", "quiet", "Check native bridge");
checkButton.type = "button";
actions.append(addButton, checkButton);
const status = node("p", "status", "Your studio is ready to set up.");
status.setAttribute("role", "status");
welcome.append(actions, status);
shell.append(header, welcome, node("footer", "", "Private by design · Works offline"));
app.replaceChildren(shell);

checkButton.addEventListener("click", async () => {
  const fixture: FixtureRoundTrip = {
    version: CONTRACT_VERSION,
    fixture: { snapshotVersion: 1, portfolio: { title: "Field notes", about: "Selected work", layout: "editorial", colorMode: "light", accent: "#a84f38" }, collections: [] },
  };
  status.textContent = "Checking native bridge…";
  try {
    const result = await invokeCommand("roundtrip_fixture", fixture);
    status.textContent = result.fixture.portfolio.title === fixture.fixture.portfolio.title ? "Native bridge is connected." : "Bridge returned an unexpected fixture.";
  } catch {
    status.textContent = "Open this screen in the native desktop app to check the bridge.";
  }
});
