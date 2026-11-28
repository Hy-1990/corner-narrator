// Optical cross-fade transition for switching between Layout and Export views on the stage.
export function previewTransition(stage) {
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let activeAnim;

  return (swap, animate) => {
    if (activeAnim) {
      activeAnim.cancel();
      activeAnim = undefined;
    }
    swap();
    if (!animate || reducedMotion.matches) return;
    activeAnim = stage.animate(
      [
        { opacity: 0.72, transform: "scale(0.992)" },
        { opacity: 1, transform: "scale(1)" },
      ],
      { duration: 200, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    );
    activeAnim.onfinish = activeAnim.oncancel = () => { activeAnim = undefined; };
  };
}
