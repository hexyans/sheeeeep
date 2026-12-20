const preview = document.querySelector('.preview');
const dialog = document.querySelector('dialog');

preview.addEventListener('click', (event) => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !dialog.showModal) return;
  event.preventDefault();
  dialog.showModal();
  // On small screens, keep the selected panel in view.
  dialog.scrollLeft = event.offsetX > preview.clientWidth / 2 ? dialog.scrollWidth : 0;
  dialog.scrollTop = event.offsetY > preview.clientHeight / 2 ? dialog.scrollHeight : 0;
});

dialog.addEventListener('click', () => dialog.close());
