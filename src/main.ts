import "./styles/tokens.css";
import "./styles/studio.css";
import { mountStudio } from "./studio/app";

const app = document.querySelector<HTMLElement>("#app");
if (!app) {
  throw new Error("Application root is missing");
}

mountStudio(app);
