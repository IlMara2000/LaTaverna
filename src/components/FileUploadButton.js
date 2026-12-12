/**
 * FileUploadButton - bottone «+» con input file nascosto.
 * Usage: FileUploadButton({ onFileSelect, accept, hint, disabled })
 * Restituisce un contenitore; getFileInput(), setDisabled(bool) pubblici.
 * Lo stile vive in community.css (.oracle-attach, come il vecchio allegato).
 */
export function FileUploadButton({ onFileSelect, accept = 'image/jpeg,image/png,image/webp,application/pdf,.pdf', hint = '', disabled = false } = {}) {
  const container = document.createElement('div');
  container.className = 'oracle-attach-wrap';

  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = accept;
  fileInput.className = 'oracle-attach-input';
  fileInput.addEventListener('change', async (e) => {
    const selected = e.target.files?.[0];
    if (selected && onFileSelect) await onFileSelect(selected);
  });

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'oracle-attach';
  button.disabled = disabled;
  button.textContent = '+';
  button.setAttribute('aria-label', 'Carica foto o PDF');
  if (hint) button.title = hint;
  button.addEventListener('click', () => fileInput.click());

  container.append(fileInput, button);
  if (hint) {
    const span = document.createElement('span');
    span.className = 'oracle-attach-hint';
    span.textContent = hint;
    container.appendChild(span);
  }

  container.setDisabled = (value) => {
    button.disabled = value;
    fileInput.disabled = value;
  };
  container.getFileInput = () => fileInput;
  return container;
}
