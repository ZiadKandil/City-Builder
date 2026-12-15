import "./ui/styles.css";
import { registerSW } from "virtual:pwa-register";
import { Game } from "./game";

const root = document.getElementById("app");
if (!root) throw new Error("Missing #app element");
const game = new Game(root);
(window as unknown as { cityGame: Game }).cityGame = game;

registerSW({ immediate: true });

for (const gestureEvent of ["gesturestart", "gesturechange", "gestureend"]) {
  document.addEventListener(gestureEvent, (event) => event.preventDefault(), { passive: false });
}
document.addEventListener("dblclick", (event) => event.preventDefault(), { passive: false });
