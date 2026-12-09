'use strict';
// Photo records remain in the original IndexedDB store for compatibility.
(() => {
  const el = selector => document.querySelector(selector);
  const defaultFolders = [
    ['Pipework', '◉', 'pipe'], ['Ductwork', '▰', 'duct'],
    ['Equipment', '⚙', 'equipment'], ['Electrical', 'ϟ', 'electrical'],
    ['Plumbing', '◆', 'plumbing'], ['Other', '✳', 'other']
  ];
  const folderButtons = el('#folder-buttons');
  const filter = el('#photo-filter');
  const site = el('#site-name');
  const status = el('#photo-status');
  let pending = null, editing = null, busy = false, galleryGeneration = 0, selectedAnnotation = null, saveQueue = Promise.resolve();
  let arrowLayoutUpdates = [], selectedDimension = null;
  let customFolders=[];
  try { const data=JSON.parse(localStorage.getItem('snapsite-photo-folders-v1')||'[]'); if(Array.isArray(data)) customFolders=data.filter(f=>Array.isArray(f)&&f.length===3&&typeof f[0]==='string'&&['pipe','duct','equipment','electrical','plumbing','other'].includes(f[2])); } catch (_) {}
  window.photoVisitLocked = () => !!(busy || pending || editing);

  function dateKey(timestamp) {
    const d = new Date(timestamp);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  function filename(item) {
    const name = (item.site || 'Unnamed site').trim().replace(/[\\/:*?"<>|]+/g, '-') || 'Unnamed site';
    const ext = ((item.file && item.file.type || '').split('/')[1] || 'jpg').replace('jpeg', 'jpg').replace(/[^a-z0-9]/gi, '') || 'jpg';
    return `${item.category} - ${name} - ${dateKey(item.created)}.${ext}`;
  }
  function readImage(blob) {
    return new Promise((resolve, reject) => {
      if (!(blob instanceof Blob)) { reject(new Error('Photo data is missing')); return; }
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error || new Error('Could not read the photo'));
      reader.readAsDataURL(blob);
    });
  }
  async function displayImage(img, blob, failure) {
    try { img.src = await readImage(blob); }
    catch (_) { img.removeAttribute('src'); if (failure) failure(); }
  }
  function allPhotos() {
    const visitId = currentVisitId;
    return new Promise((resolve, reject) => {
      if (!db) { reject(new Error('Device storage unavailable')); return; }
      try {
        const request = db.transaction('photos', 'readonly').objectStore('photos').getAll();
        request.onsuccess = () => resolve(request.result.filter(item => item.visitId === visitId).sort((a, b) => b.created - a.created));
        request.onerror = () => reject(request.error);
      } catch (error) { reject(error); }
    });
  }
  function writePhoto(item) {
    return new Promise((resolve, reject) => {
      if (!db) { reject(new Error('Device storage unavailable')); return; }
      try {
        const tx = db.transaction('photos', 'readwrite');
        tx.objectStore('photos').put(item);
        tx.oncomplete = resolve;
        tx.onabort = tx.onerror = () => reject(tx.error || new Error('Save failed'));
      } catch (error) { reject(error); }
    });
  }
  function deletePhoto(id) {
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction('photos', 'readwrite');
        tx.objectStore('photos').delete(id);
        tx.oncomplete = resolve;
        tx.onabort = tx.onerror = () => reject(tx.error || new Error('Delete failed'));
      } catch (error) { reject(error); }
    });
  }
  function setBusy(value) {
    busy = value;
    folderButtons.querySelectorAll('button').forEach(button => { button.disabled = value; });
  }
  function resetPending() {
    pending = null;
    el('#sort-photo').hidden = true;
    el('#pending-preview').removeAttribute('src');
    el('#photo-input').value = '';
    el('#upload-input').value = '';
  }
  function showPending(item, saved) {
    pending = item;
    el('#sort-photo').hidden = false;
    el('#photo-display-error').hidden = true;
    const img = el('#pending-preview');
    img.onerror = () => { el('#photo-display-error').hidden = false; };
    displayImage(img, item.file, () => { el('#photo-display-error').hidden = false; });
    status.textContent = saved ? 'Saved on this device. Tap a folder to file it.' : 'Saving photo on this device…';
  }
  function renderFolders() {
    const previous=filter.value;folderButtons.replaceChildren();filter.replaceChildren(new Option('All folders',''));
    [...defaultFolders,...customFolders].forEach(([name, icon, color]) => {
      const button = document.createElement('button');
      button.type = 'button'; button.className = `folder-button ${color}`;
      const symbol = document.createElement('span'); symbol.className = 'folder-icon'; symbol.textContent = icon;
      const label = document.createElement('strong'); label.textContent = name;
      button.append(symbol, label); button.addEventListener('click', () => filePhoto(name)); folderButtons.append(button);
      filter.add(new Option(name, name));
    });
    if([...filter.options].some(option=>option.value===previous))filter.value=previous;
    const list=el('#custom-folder-list');list.replaceChildren();
    customFolders.forEach(folder=>{const row=document.createElement('div');row.className='custom-folder-row';const name=document.createElement('span');name.textContent=`${folder[1]} ${folder[0]}`;const del=document.createElement('button');del.type='button';del.className='delete';del.textContent='Remove';del.setAttribute('aria-label',`Remove folder ${folder[0]}`);del.addEventListener('click',async()=>{
      if(!db){toast('Device storage is unavailable.');return}
      const req=db.transaction('photos','readonly').objectStore('photos').getAll();req.onsuccess=()=>{
        if(req.result.some(photo=>photo.category===folder[0])){toast('This folder contains photos. Keep it to access them.');return}
        if(!confirm(`Remove the empty folder ${folder[0]}?`))return;
        const next=customFolders.filter(f=>f[0]!==folder[0]);try{localStorage.setItem('snapsite-photo-folders-v1',JSON.stringify(next));customFolders=next;renderFolders()}catch(_){toast('Could not remove the folder.')}
      };req.onerror=()=>toast('Could not check folder contents.');
    });row.append(name,del);list.append(row)});
  }
  el('#folder-form').addEventListener('submit',event=>{
    event.preventDefault();const name=el('#folder-name').value.trim();if(!name)return;
    if(name.toLowerCase()==='unsorted'||[...defaultFolders,...customFolders].some(folder=>folder[0].toLowerCase()===name.toLowerCase())){toast('Choose a different folder name.');return}
    const next=[...customFolders,[name,el('#folder-shape').value,el('#folder-color').value]];
    try{localStorage.setItem('snapsite-photo-folders-v1',JSON.stringify(next));customFolders=next;el('#folder-name').value='';renderFolders();toast('Folder button added.')}catch(_){toast('Could not save the folder on this device.')}
  });
  renderFolders();
  async function capture(input) {
    const file = input.files && input.files[0];
    if (!file) return;
    if (!currentVisitId) { input.value=''; toast('Visits are still loading.'); return; }
    if (pending || busy) { input.value = ''; toast('Choose a folder for the current photo first.'); return; }
    const item = { id: makeId(), created: Date.now(), category: 'Unsorted', site: site.value.trim(), visitId: currentVisitId, file, annotations: [] };
    setBusy(true); showPending(item, false); el('#sort-photo').scrollIntoView({ block: 'start' });
    try {
      await writePhoto(item);
      status.textContent = 'Saved on this device. Tap a folder to file it.';
      setBusy(false); await renderGallery();
    } catch (error) {
      console.error('Photo save failed:', error);
      status.textContent = 'Photo not saved. Check browser storage and try again.';
      toast('Could not save the photo on this device.');
      // Keep the preview visible, but do not allow filing a photo that was not saved.
      busy = false;
    } finally { input.value = ''; }
  }
  ['#photo-input', '#upload-input'].forEach(selector => {
    const input = el(selector);
    input.addEventListener('click', event => {
      if (pending || busy) { event.preventDefault(); toast('Choose a folder for the current photo first.'); }
    });
    input.addEventListener('change', () => capture(input));
  });
  async function filePhoto(category) {
    if (!pending || busy) return;
    setBusy(true);
    const item = { ...pending, category, site: site.value.trim() || pending.site };
    try {
      await writePhoto(item);
      resetPending(); filter.value = '';
      await renderGallery(item.id);
      toast(`Saved to ${category}. Tap the photo to annotate.`);
    } catch (error) {
      console.error('Photo filing failed:', error);
      status.textContent = 'Could not file the photo. It remains in Unsorted; try again.';
    } finally { setBusy(false); }
  }
  el('#cancel-photo').addEventListener('click', async () => {
    if (!pending || busy || !confirm('Delete this photo? This cannot be undone.')) return;
    try { if (db) await deletePhoto(pending.id); resetPending(); setBusy(false); await renderGallery(); await restorePending(); }
    catch (_) { toast('Could not delete the photo.'); }
  });
  async function renderGallery(focusId) {
    const generation = ++galleryGeneration;
    const root = el('#photo-list');
    let items;
    try { items = await allPhotos(); }
    catch (_) { root.textContent = 'Photos could not be loaded. Check device storage and refresh.'; return; }
    if (generation !== galleryGeneration) return;
    root.replaceChildren();
    items = items.filter(item => !filter.value || item.category === filter.value);
    if (!items.length) {
      const empty = document.createElement('div'); empty.className = 'empty';
      empty.textContent = 'No photos here yet. Capture a site detail to get started.'; root.append(empty); return;
    }
    const groups = new Map();
    items.forEach(item => {
      const group = `${item.category} / ${dateKey(item.created)}`;
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(item);
    });
    for (const [name, photos] of groups) {
      const group = document.createElement('section'); group.className = 'photo-group';
      const title = document.createElement('h5'); title.textContent = `▸ ${name}`;
      const grid = document.createElement('div'); grid.className = 'group-grid';
      for (const item of photos) {
        const card = document.createElement('article'); card.className = 'photo-card';
        const open = document.createElement('button'); open.type = 'button'; open.className = 'photo-open';
        open.setAttribute('aria-label', `Open ${filename(item)}`);
        const img = document.createElement('img'); img.alt = `${item.category} site photo`;
        img.onerror = () => { img.alt = 'Image could not be displayed. Tap to open.'; img.classList.add('image-error'); };
        displayImage(img, item.file, () => { img.alt = 'Photo data could not be read.'; img.classList.add('image-error'); });
        const action = document.createElement('span'); action.className = 'photo-action';
        action.textContent = item.category === 'Unsorted' ? 'Choose folder' : 'Tap to annotate';
        open.append(img, action);
        open.addEventListener('click', () => {
          if (item.category === 'Unsorted') { showPending(item, true); el('#sort-photo').scrollIntoView({block:'start'}); }
          else openEditor(item);
        });
        const info = document.createElement('div'); info.className = 'photo-info';
        const details = document.createElement('div'); details.className = 'photo-details';
        if (!(item.annotations || []).length) {
          const reminder = document.createElement('span'); reminder.className = 'annotation-reminder'; reminder.textContent = '● Annotation later'; details.append(reminder);
        }
        const file = document.createElement('span'); file.className = 'photo-name'; file.textContent = filename(item); details.append(file);
        const del = document.createElement('button'); del.className = 'delete'; del.textContent = 'Delete';
        del.addEventListener('click', async () => {
          if (!confirm('Delete this photo? This cannot be undone.')) return;
          try {
            if (editing && editing.id === item.id) { await saveQueue; closeEditor(); }
            await deletePhoto(item.id);
            if (pending && pending.id === item.id) resetPending();
            await renderGallery(); await restorePending();
          } catch (_) { toast('Could not delete the photo.'); }
        });
        info.append(details, del); card.append(open, info); grid.append(card);
        if (item.id === focusId) open.dataset.justSaved = 'true';
      }
      group.append(title, grid); root.append(group);
    }
    if (focusId) root.querySelector('[data-just-saved]')?.scrollIntoView({block:'center'});
  }
  async function restorePending() {
    const visitId=currentVisitId;
    try {
      const items = await allPhotos();
      if (visitId!==currentVisitId) return;
      const draft = items.find(item => item.category === 'Unsorted');
      if (draft && !pending) { showPending(draft, true); setBusy(false); }
    } catch (_) { /* Gallery displays storage errors. */ }
  }
  filter.addEventListener('change', () => renderGallery());
  function openEditor(item) {
    selectedAnnotation = null;
    editing = { ...item, annotations: item.annotations || [] };
    const img = el('#editor-image');
    img.onerror = () => toast('This photo could not be displayed.');
    img.onload = () => requestAnimationFrame(refreshArrowLayout);
    displayImage(img, item.file, () => toast('This photo could not be read.'));
    el('#annotation-editor').hidden = false; renderAnnotations();
    el('#annotation-editor').scrollIntoView({block:'start'});
  }
  function refreshArrowLayout() { arrowLayoutUpdates.forEach(update => update()); }
  if ('ResizeObserver' in window) {
    new ResizeObserver(() => requestAnimationFrame(refreshArrowLayout)).observe(el('#annotation-layer'));
  } else {
    window.addEventListener('resize', () => requestAnimationFrame(refreshArrowLayout));
  }
  function closeEditor() { arrowLayoutUpdates = []; selectedDimension = null; el('#dimension-form').hidden = true; editing = null; selectedAnnotation = null; el('#annotation-editor').hidden = true; el('#editor-image').removeAttribute('src'); }
  el('#close-editor').addEventListener('click', async () => {
    const button = el('#close-editor');
    if (!editing || button.disabled) return;
    if (!applyDimension()) return;
    button.disabled = true;
    try { await saveAnnotations(); closeEditor(); await renderGallery(); }
    catch (_) { toast('Could not save annotations. Please try again before closing.'); }
    finally { button.disabled = false; }
  });
  function saveAnnotations() {
    if (!editing) return Promise.resolve();
    // Capture a snapshot now and serialize writes so older edits cannot overwrite newer ones.
    const snapshot = { ...editing, annotations: JSON.parse(JSON.stringify(editing.annotations)) };
    const operation = saveQueue.catch(() => {}).then(() => writePhoto(snapshot));
    saveQueue = operation;
    operation.catch(error => { console.error('Annotation save failed:', error); toast('Could not save annotations. Check device storage.'); });
    return operation;
  }
  function addAnnotation(text) {
    if (!editing) return;
    editing.annotations.push({id:makeId(), text, x:10, y:10}); renderAnnotations(); saveAnnotations();
  }
  document.querySelectorAll('[data-label]').forEach(button => button.addEventListener('click', () => addAnnotation(button.dataset.label)));
  el('#custom-annotation').addEventListener('click', () => {
    const text = prompt('Annotation text:'); if (text && text.trim()) addAnnotation(text.trim().slice(0,100));
  });
  el('#standalone-line').addEventListener('click', () => {
    if (!editing) return;
    editing.annotations.push({ id:makeId(), text:'', standalone:true, x:10, y:10, arrow:{x:55, y:45, style:'arrow'} });
    renderAnnotations(); saveAnnotations();
  });
  el('#numbered-flag').addEventListener('click', () => {
    if (!editing) return;
    const existingMax = editing.annotations.reduce((max, item) => Math.max(max, Number.isSafeInteger(item.flagNumber) ? item.flagNumber : 0), 0);
    const next = Math.max(existingMax + 1, Number.isSafeInteger(editing.nextFlagNumber) ? editing.nextFlagNumber : 1);
    editing.nextFlagNumber = next + 1;
    editing.annotations.push({ id:makeId(), flagNumber:next, x:10 + ((next - 1) % 5) * 12, y:10 + (Math.floor((next - 1) / 5) % 5) * 12 });
    renderAnnotations(); saveAnnotations();
  });
  function applyDimension() {
    if (!selectedDimension || el('#dimension-form').hidden) return true;
    const input = el('#dimension-value');
    if (!input.checkValidity()) { input.reportValidity(); return false; }
    selectedDimension.value = input.value === '' ? null : input.value;
    selectedDimension.unit = el('#dimension-unit').value;
    return true;
  }
  function openDimension(annotation) {
    if (selectedDimension && selectedDimension !== annotation && !applyDimension()) return;
    if (selectedDimension && selectedDimension !== annotation) saveAnnotations();
    selectedDimension = annotation; selectedAnnotation = null;
    el('#dimension-value').value = annotation.value == null ? '' : annotation.value;
    el('#dimension-unit').value = annotation.unit || 'mm';
    el('#dimension-form').hidden = false;
    renderAnnotations();
  }
  el('#add-dimension').addEventListener('click', () => {
    if (!editing || !applyDimension()) return;
    const dimension = { id:makeId(), kind:'dimension', start:{x:20,y:50}, end:{x:75,y:50}, value:null, unit:'mm' };
    editing.annotations.push(dimension); openDimension(dimension); saveAnnotations();
  });
  el('#dimension-form').addEventListener('submit', async event => {
    event.preventDefault(); if (!applyDimension()) return;
    renderAnnotations();
    try { await saveAnnotations(); selectedDimension = null; el('#dimension-form').hidden = true; renderAnnotations(); toast('Dimension saved.'); }
    catch (_) { toast('Could not save the dimension. Please try again.'); }
  });
  el('#dimension-delete').addEventListener('click', () => {
    if (!editing || !selectedDimension) return;
    editing.annotations = editing.annotations.filter(item => item.id !== selectedDimension.id);
    selectedDimension = null; el('#dimension-form').hidden = true; renderAnnotations(); saveAnnotations();
  });
  const annotationColors = {
    'soft-sage': {label:'Gentle · Sage', line:'#416d57', background:'#e3f0e5'},
    'soft-blue': {label:'Gentle · Blue', line:'#426a8b', background:'#e4eef7'},
    'soft-purple': {label:'Gentle · Lavender', line:'#735582', background:'#f0e7f5'},
    'bright-orange': {label:'Attention · Orange', line:'#bd4800', background:'#fff0d5'},
    'bright-red': {label:'Attention · Red', line:'#b91c1c', background:'#ffe7e7'},
    'bright-blue': {label:'Attention · Blue', line:'#0057c2', background:'#e2efff'}
  };
  function renderAnnotations() {
    const layer = el('#annotation-layer'); layer.replaceChildren(); arrowLayoutUpdates = [];
    if (!editing) return;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.classList.add('annotation-arrows'); svg.setAttribute('aria-hidden', 'true');
    const defs = document.createElementNS(ns, 'defs');
    const markerShapes = {
      arrow: ['M 0 0 L 10 5 L 0 10 z', true],
      'open-arrow': ['M 1 1 L 9 5 L 1 9', false],
      'open-circle': ['M 5 1 A 4 4 0 1 0 5 9 A 4 4 0 1 0 5 1', false],
      'open-triangle': ['M 1 1 L 9 5 L 1 9 z', false]
    };
    Object.entries(annotationColors).forEach(([colorKey, color]) => Object.entries(markerShapes).forEach(([style, [path, filled]]) => {
      const marker = document.createElementNS(ns, 'marker');
      marker.setAttribute('id', `arrow-head-${style}-${colorKey}`); marker.setAttribute('viewBox', '0 0 10 10');
      marker.setAttribute('refX', '9'); marker.setAttribute('refY', '5');
      marker.setAttribute('markerWidth', '9'); marker.setAttribute('markerHeight', '9'); marker.setAttribute('orient', 'auto');
      const head = document.createElementNS(ns, 'path'); head.setAttribute('d', path);
      head.setAttribute('fill', filled ? color.line : 'none'); head.setAttribute('stroke', color.line); head.setAttribute('stroke-width', '1.5');
      head.setAttribute('stroke-linejoin', 'round'); marker.append(head); defs.append(marker);
    }));
    const tickMarker = document.createElementNS(ns, 'marker');
    tickMarker.setAttribute('id', 'dimension-tick'); tickMarker.setAttribute('viewBox', '0 0 10 10');
    tickMarker.setAttribute('refX', '5'); tickMarker.setAttribute('refY', '5');
    tickMarker.setAttribute('markerWidth', '7'); tickMarker.setAttribute('markerHeight', '7'); tickMarker.setAttribute('orient', 'auto');
    const tick = document.createElementNS(ns, 'path'); tick.setAttribute('d', 'M 5 0 L 5 10'); tick.setAttribute('stroke', '#0057c2'); tick.setAttribute('stroke-width', '2');
    tickMarker.append(tick); defs.append(tickMarker);
    svg.append(defs); layer.append(svg);
    layer.onpointerdown = event => {
      if (event.target !== layer) return;
      selectedAnnotation = null;
      layer.querySelectorAll('.annotation-controls').forEach(node => { node.hidden = true; });
      layer.querySelectorAll('.arrow-tip').forEach(node => node.classList.remove('is-visible'));
      requestAnimationFrame(refreshArrowLayout);
    };
    editing.annotations.forEach(annotation => {
      if (annotation.kind === 'dimension') { renderDimension(annotation, layer, svg, ns); return; }
      const box = document.createElement('div'); box.className = 'annotation-box' + (annotation.flagNumber ? ' annotation-flag' : ''); box.tabIndex = 0;
      const annotationName = annotation.flagNumber ? `Flag ${annotation.flagNumber}` : (annotation.text || 'Line');
      box.setAttribute('aria-label', `${annotationName}: long press or press Enter for options`);
      box.addEventListener('contextmenu', event => event.preventDefault());
      const controls = document.createElement('div'); controls.className = 'annotation-controls';
      controls.hidden = selectedAnnotation !== annotation.id;
      box.style.left = `${annotation.x}%`; box.style.top = `${annotation.y}%`;
      const text = document.createElement('span'); text.textContent = annotation.flagNumber ? String(annotation.flagNumber) : (annotation.standalone ? 'Line' : annotation.text);
      const arrowToggle = document.createElement('button'); arrowToggle.type = 'button'; arrowToggle.className = 'arrow-toggle'; arrowToggle.textContent = '↗';
      arrowToggle.setAttribute('aria-label', `${annotation.arrow ? 'Remove' : 'Add'} arrow for ${annotation.text}`);
      arrowToggle.setAttribute('aria-pressed', String(!!annotation.arrow));
      arrowToggle.title = annotation.arrow ? 'Remove arrow' : 'Add arrow';
      arrowToggle.addEventListener('pointerdown', event => event.stopPropagation());
      arrowToggle.addEventListener('click', () => {
        if (annotation.arrow) delete annotation.arrow;
        else annotation.arrow = { x: Math.min(90, annotation.x + 35), y: Math.min(90, annotation.y + 30) };
        renderAnnotations(); saveAnnotations();
      });
      const del = document.createElement('button'); del.type = 'button'; del.className = 'annotation-delete'; del.textContent = 'Delete'; del.setAttribute('aria-label', `Delete ${annotationName}`);
      del.addEventListener('pointerdown', event => event.stopPropagation());
      del.addEventListener('click', () => { editing.annotations = editing.annotations.filter(a => a.id !== annotation.id); renderAnnotations(); saveAnnotations(); });
      box.append(text);
      if (!annotation.standalone && !annotation.flagNumber) controls.append(arrowToggle);
      if (annotation.arrow) {
        const styleSelect = document.createElement('select'); styleSelect.className = 'arrow-style';
        styleSelect.setAttribute('aria-label', `Line end style for ${annotation.text || 'line'}`);
        [['arrow', 'Arrowhead'], ['none', 'No arrowhead'], ['open-arrow', 'Open arrow'], ['open-circle', 'Open circle'], ['open-triangle', 'Open triangle']].forEach(([value, label]) => styleSelect.add(new Option(label, value)));
        styleSelect.value = annotation.arrow.style || 'arrow';
        styleSelect.addEventListener('pointerdown', event => event.stopPropagation());
        styleSelect.addEventListener('change', () => { annotation.arrow.style = styleSelect.value; updateMarker(); saveAnnotations(); });
        controls.append(styleSelect);
      }
      const colorSelect = document.createElement('select'); colorSelect.className = 'annotation-color';
      colorSelect.setAttribute('aria-label', `Color for ${annotationName}`);
      Object.entries(annotationColors).forEach(([value, color]) => colorSelect.add(new Option(color.label, value)));
      colorSelect.value = annotationColors[annotation.color] ? annotation.color : 'bright-orange';
      colorSelect.addEventListener('pointerdown', event => event.stopPropagation());
      colorSelect.addEventListener('change', () => { annotation.color = colorSelect.value; updateColor(); saveAnnotations(); });
      controls.append(colorSelect, del); box.append(controls);
      let line, tip;
      function setSelection() {
        selectedAnnotation = annotation.id;
        layer.querySelectorAll('.annotation-controls').forEach(node => { node.hidden = true; });
        layer.querySelectorAll('.arrow-tip').forEach(node => node.classList.remove('is-visible'));
        controls.hidden = false;
        if (tip) tip.classList.add('is-visible');
        requestAnimationFrame(refreshArrowLayout);
      }
      box.addEventListener('keydown', event => {
        if (event.target === box && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); setSelection(); }
      });
      function updateColor() {
        const color = annotationColors[annotation.color] || annotationColors['bright-orange'];
        box.style.backgroundColor = color.background; box.style.borderColor = color.line;
        if (line) { line.style.stroke = color.line; updateMarker(); }
        if (tip) tip.style.setProperty('--tip-color', color.line);
      }

      if (annotation.arrow) {
        line = document.createElementNS(ns, 'line'); updateMarker(); svg.append(line);
        tip = document.createElement('button'); tip.type = 'button'; tip.className = 'arrow-tip';
        tip.setAttribute('aria-label', `Drag arrow tip for ${annotation.text}`); tip.title = 'Drag arrow tip';
        tip.style.left = `${annotation.arrow.x}%`; tip.style.top = `${annotation.arrow.y}%`;
        tip.classList.toggle('is-visible', selectedAnnotation === annotation.id);
        tip.addEventListener('keydown', event => {
          const delta = {ArrowLeft:[-1,0], ArrowRight:[1,0], ArrowUp:[0,-1], ArrowDown:[0,1]}[event.key];
          if (!delta) return;
          event.preventDefault();
          annotation.arrow.x = Math.max(1, Math.min(99, annotation.arrow.x + delta[0]));
          annotation.arrow.y = Math.max(1, Math.min(99, annotation.arrow.y + delta[1]));
          tip.style.left = `${annotation.arrow.x}%`; tip.style.top = `${annotation.arrow.y}%`;
          updateLine(); saveAnnotations();
        });
        tip.addEventListener('pointerdown', event => {
          event.preventDefault(); event.stopPropagation(); tip.classList.add('is-dragging'); tip.setPointerCapture(event.pointerId);
          function move(e) {
            const bounds = layer.getBoundingClientRect();
            if (!bounds.width || !bounds.height) return;
            annotation.arrow.x = Math.max(1, Math.min(99, 100 * (e.clientX - bounds.left) / bounds.width));
            annotation.arrow.y = Math.max(1, Math.min(99, 100 * (e.clientY - bounds.top) / bounds.height));
            tip.style.left = `${annotation.arrow.x}%`; tip.style.top = `${annotation.arrow.y}%`; updateLine();
          }
          function end() { tip.removeEventListener('pointermove', move); tip.removeEventListener('pointerup', end); tip.removeEventListener('pointercancel', end); tip.classList.remove('is-dragging'); saveAnnotations(); }
          tip.addEventListener('pointermove', move); tip.addEventListener('pointerup', end); tip.addEventListener('pointercancel', end);
        });
        layer.append(tip);
      }
      function updateMarker() {
        if (!line) return;
        const style = annotation.arrow.style || 'arrow';
        if (style === 'none') line.removeAttribute('marker-end');
        else line.setAttribute('marker-end', `url(#arrow-head-${style}-${annotationColors[annotation.color] ? annotation.color : 'bright-orange'})`);
      }
      function updateLine() {
        if (!line || !layer.clientWidth || !layer.clientHeight) return;
        line.setAttribute('x1', `${annotation.x + 50 * box.offsetWidth / layer.clientWidth}%`);
        line.setAttribute('y1', `${annotation.y + 50 * box.offsetHeight / layer.clientHeight}%`);
        line.setAttribute('x2', `${annotation.arrow.x}%`); line.setAttribute('y2', `${annotation.arrow.y}%`);
      }
      box.addEventListener('pointerdown', event => {
        if (event.target.closest('button, select')) return;
        event.preventDefault(); box.setPointerCapture(event.pointerId);
        const bounds = layer.getBoundingClientRect(), rect = box.getBoundingClientRect(), dx = event.clientX-rect.left, dy = event.clientY-rect.top;
        const startX = event.clientX, startY = event.clientY;
        let moved = false, longPressed = false;
        const hold = setTimeout(() => { if (!moved) { longPressed = true; setSelection(); } }, 500);
        function move(e) {
          if (!bounds.width || !bounds.height || longPressed) return;
          if (Math.hypot(e.clientX-startX, e.clientY-startY) < 8 && !moved) return;
          moved = true; clearTimeout(hold);
          annotation.x = Math.max(0, Math.min(100*(bounds.width-box.offsetWidth)/bounds.width, 100*(e.clientX-bounds.left-dx)/bounds.width));
          annotation.y = Math.max(0, Math.min(100*(bounds.height-box.offsetHeight)/bounds.height, 100*(e.clientY-bounds.top-dy)/bounds.height));
          box.style.left = `${annotation.x}%`; box.style.top = `${annotation.y}%`; updateLine();
        }
        function end() { clearTimeout(hold); box.removeEventListener('pointermove', move); box.removeEventListener('pointerup', end); box.removeEventListener('pointercancel', end); if (moved) saveAnnotations(); }
        box.addEventListener('pointermove', move); box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end);
      });
      layer.append(box); updateColor(); arrowLayoutUpdates.push(updateLine); requestAnimationFrame(updateLine);
    });
  }
  function renderDimension(annotation, layer, svg, ns) {
    const line = document.createElementNS(ns, 'line');
    line.classList.add('dimension-line');
    line.setAttribute('marker-start', 'url(#dimension-tick)'); line.setAttribute('marker-end', 'url(#dimension-tick)'); svg.append(line);
    const label = document.createElement('button'); label.type = 'button'; label.className = 'dimension-label';
    label.textContent = annotation.value == null || annotation.value === '' ? 'Set distance' : `${annotation.value} ${annotation.unit || 'mm'}`;
    label.setAttribute('aria-label', `Edit dimension: ${label.textContent}`);
    label.addEventListener('click', () => openDimension(annotation)); layer.append(label);
    const endpoints = ['start', 'end'].map((which, index) => {
      const point = document.createElement('button'); point.type = 'button'; point.className = 'dimension-point';
      point.classList.toggle('is-selected', selectedDimension === annotation);
      point.setAttribute('aria-label', `Drag dimension ${index === 0 ? 'start' : 'end'} point`);
      point.addEventListener('pointerdown', event => {
        event.preventDefault(); event.stopPropagation(); point.setPointerCapture(event.pointerId); point.classList.add('is-dragging');
        function move(e) {
          const bounds = layer.getBoundingClientRect(); if (!bounds.width || !bounds.height) return;
          annotation[which].x = Math.max(0, Math.min(100, 100 * (e.clientX - bounds.left) / bounds.width));
          annotation[which].y = Math.max(0, Math.min(100, 100 * (e.clientY - bounds.top) / bounds.height));
          update();
        }
        function end() { point.classList.remove('is-dragging'); point.removeEventListener('pointermove', move); point.removeEventListener('pointerup', end); point.removeEventListener('pointercancel', end); saveAnnotations(); }
        point.addEventListener('pointermove', move); point.addEventListener('pointerup', end); point.addEventListener('pointercancel', end);
      });
      point.addEventListener('keydown', event => {
        const delta = {ArrowLeft:[-1,0], ArrowRight:[1,0], ArrowUp:[0,-1], ArrowDown:[0,1]}[event.key];
        if (!delta) return; event.preventDefault();
        annotation[which].x = Math.max(0, Math.min(100, annotation[which].x + delta[0]));
        annotation[which].y = Math.max(0, Math.min(100, annotation[which].y + delta[1])); update(); saveAnnotations();
      });
      layer.append(point); return point;
    });
    function update() {
      line.setAttribute('x1', `${annotation.start.x}%`); line.setAttribute('y1', `${annotation.start.y}%`);
      line.setAttribute('x2', `${annotation.end.x}%`); line.setAttribute('y2', `${annotation.end.y}%`);
      endpoints[0].style.left = `${annotation.start.x}%`; endpoints[0].style.top = `${annotation.start.y}%`;
      endpoints[1].style.left = `${annotation.end.x}%`; endpoints[1].style.top = `${annotation.end.y}%`;
      label.style.left = `${(annotation.start.x + annotation.end.x) / 2}%`; label.style.top = `${(annotation.start.y + annotation.end.y) / 2}%`;
    }
    arrowLayoutUpdates.push(update); update();
  }
  function init() { filter.value=''; renderGallery(); restorePending(); }
  window.addEventListener('snapsite-visit-changed', () => { resetPending(); init(); });
  window.addEventListener('snapsite-db-ready', init);
  if (db) init();
})();
