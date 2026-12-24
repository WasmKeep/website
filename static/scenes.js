// The small pictures: each stands still until its button is pressed, then
// plays once (the movement is in sass/_scenes.scss). Without this script, or
// with prefers-reduced-motion, they stand still and have no button.
(() => {
  "use strict";
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
  for (const scene of document.querySelectorAll("[data-scene]")) {
    const button = scene.querySelector(".scene-play");
    const show = () => { button.hidden = calm.matches; };
    show();
    calm.addEventListener("change", show);
    button.addEventListener("click", () => {
      scene.classList.remove("playing");
      void scene.offsetWidth; // so that it starts again from the beginning
      scene.classList.add("playing");
    });
  }
})();
