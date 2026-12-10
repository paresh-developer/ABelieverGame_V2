import { AdminPanel } from "../ui/AdminPanel";

// admin.html: two tabs. "Live game" is the panel for a game open in another tab; "Model studio"
// shows one character at a time in a scene of its own (loaded only when first opened).
new AdminPanel(document.getElementById("admin-panel")!);

const live = document.getElementById("live")!;
const studioHost = document.getElementById("studio")!;
const buttons = [...document.querySelectorAll<HTMLButtonElement>("#tabs button")];
let studio: Promise<{ setRunning(on: boolean): void }> | null = null;

function show(tab: string) {
  const isStudio = tab === "studio";
  live.hidden = isStudio;
  studioHost.hidden = !isStudio;
  studioHost.style.display = isStudio ? "flex" : "none";
  for (const b of buttons) b.classList.toggle("on", b.dataset.tab === tab);
  if (isStudio && !studio) studio = import("../studio/StudioPanel").then((m) => new m.StudioPanel(studioHost));
  // the studio draws only while it is the tab on show
  void studio?.then((s) => s.setRunning(isStudio));
  history.replaceState(null, "", isStudio ? "#studio" : "#");
}

for (const b of buttons) b.onclick = () => show(b.dataset.tab!);
show(location.hash === "#studio" ? "studio" : "live");
