import { createRoot } from "react-dom/client";
import App, { ROUTE_PRELOADS } from "./App.tsx";
import "./index.css";

const mount = () => createRoot(document.getElementById("root")!).render(<App />);
// Precarga el chunk de la página actual: el HTML prerenderizado sigue visible
// hasta que React puede pintar la página completa (sin pantalla en blanco).
const match = ROUTE_PRELOADS.find(([re]) => re.test(location.pathname));
if (match) match[1]().then(mount, mount);
else mount();
