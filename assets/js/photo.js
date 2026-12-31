// Arrow keys and swipes move between photographs. The links work without this.
{
  const go = rel => document.querySelector(`a[rel=${rel}]`)?.click();

  addEventListener('keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.key === 'ArrowRight') go('next');
    if (e.key === 'ArrowLeft') go('prev');
  });

  let start = null;
  const zoomed = () => (window.visualViewport?.scale ?? 1) > 1.05;
  addEventListener('touchstart', e => {
    start = e.touches.length === 1 && !zoomed() ? e.touches[0] : null;
  }, { passive: true });
  addEventListener('touchend', e => {
    if (!start || zoomed()) return;
    const dx = e.changedTouches[0].clientX - start.clientX;
    const dy = e.changedTouches[0].clientY - start.clientY;
    start = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) go(dx < 0 ? 'next' : 'prev');
  }, { passive: true });
}
