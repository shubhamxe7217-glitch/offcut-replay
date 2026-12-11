(function (global) {
  "use strict";
  const svgNS = "http://www.w3.org/2000/svg";

  function readRing(value, index) {
    const lines = value.trim().split(/\r?\n/);
    return lines.map((line, corner) => {
      const pair = line.trim().split(/[\s,]+/);
      if (pair.length !== 2 || !pair.every(n => n !== "" && Number.isFinite(Number(n)))) {
        throw new Error("Zone " + (index + 1) + ", corner " + (corner + 1) + " needs an X and a Y in millimetres.");
      }
      return {x: Number(pair[0]), y: Number(pair[1])};
    });
  }

  function open(sheet, onSave) {
    const opener = document.activeElement;
    const dialog = document.createElement("dialog");
    dialog.className = "zone-editor";
    dialog.setAttribute("aria-labelledby", "zone-title");
    dialog.innerHTML = `<header><h2 id="zone-title">No-cut zones</h2><button type="button" class="small-link" data-action="cancel">Cancel</button></header>
      <p>Mark holes or damage inside the stock. Parts and recovered offcuts must fit in the remaining material.</p>
      <svg class="zone-map" aria-label="Stock outline and no-cut zones"></svg>
      <p>Add a zone, then tap its corners in order or enter one X, Y pair per line, in mm from the top-left bounding corner. Each zone needs at least three corners.</p>
      <div class="zone-list"></div>
      <p class="form-error" role="status"></p>
      <footer><button type="button" class="button subtle" data-action="add">Add zone</button>
      <button type="button" class="button optimize" data-action="save">Save zones</button></footer>`;
    document.body.append(dialog);
    const map = dialog.querySelector("svg");
    map.setAttribute("viewBox", [0, 0, sheet.width, sheet.height].join(" "));
    const list = dialog.querySelector(".zone-list");
    const message = dialog.querySelector('[role="status"]');
    const save = dialog.querySelector('[data-action="save"]');
    const source = sheet.holes === undefined ? [] : sheet.holes;
    const values = Array.isArray(source) ? source.map(ring =>
      Array.isArray(ring) ? ring.map(p => p?.x + ", " + p?.y).join("\n") : ""
    ) : [""];
    let selected = values.length - 1;

    function polygon(points, className) {
      const shape = document.createElementNS(svgNS, "polygon");
      shape.setAttribute("points", points.map(p => p.x + "," + p.y).join(" "));
      shape.setAttribute("class", className);
      shape.setAttribute("vector-effect", "non-scaling-stroke");
      map.append(shape);
    }

    function refresh() {
      map.replaceChildren();
      let outer;
      try { outer = OffcutEngine.validateSheet({...sheet, holes: []}).polygon; }
      catch (ex) {
        message.textContent = ex.message + " Replace the stock outline before editing exclusions.";
        save.disabled = true;
        return;
      }
      polygon(outer, "zone-stock");
      let error = "";
      const holes = [];
      values.forEach((value, i) => {
        try {
          const ring = readRing(value, i);
          holes.push(ring);
          polygon(ring, "zone-exclusion" + (i === selected ? " selected" : ""));
        } catch (ex) { error ||= ex.message; }
      });
      if (!error) {
        try { OffcutEngine.validateSheet({...sheet, holes}); }
        catch (ex) { error = ex.message; }
      }
      message.textContent = error;
      save.disabled = Boolean(error);
      return {...sheet, holes};
    }

    function fields() {
      list.replaceChildren();
      values.forEach((value, i) => {
        const row = document.createElement("div");
        const label = document.createElement("label");
        label.textContent = "Zone " + (i + 1) + " corners (X, Y in mm)";
        const input = document.createElement("textarea");
        input.rows = 3;
        input.value = value;
        input.onfocus = () => { selected = i; refresh(); };
        input.oninput = () => { values[i] = input.value; refresh(); };
        label.append(input);
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "small-link";
        remove.textContent = "Remove zone " + (i + 1);
        remove.onclick = () => {
          values.splice(i, 1);
          selected = Math.min(i, values.length - 1);
          fields();
          (list.querySelectorAll("textarea")[selected] || dialog.querySelector('[data-action="add"]')).focus();
        };
        row.append(label, remove);
        list.append(row);
      });
      refresh();
    }
    map.onclick = event => {
      if (selected < 0) return;
      const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(map.getScreenCTM().inverse());
      if (p.x < 0 || p.y < 0 || p.x > sheet.width || p.y > sheet.height) return;
      const point = [p.x, p.y].map(n => Math.round(n * 100) / 100).join(", ");
      values[selected] = (values[selected].trimEnd() + "\n" + point).trim();
      list.querySelectorAll("textarea")[selected].value = values[selected];
      refresh();
    };
    dialog.querySelector('[data-action="add"]').onclick = () => {
      selected = values.push("") - 1;
      fields();
      list.querySelectorAll("textarea")[selected].focus();
    };
    dialog.querySelector('[data-action="cancel"]').onclick = () => dialog.close();
    save.onclick = () => {
      const next = refresh();
      if (!save.disabled) {
        dialog.close();
        onSave(next);
      }
    };
    dialog.addEventListener("close", () => {
      dialog.remove();
      if (opener?.isConnected) opener.focus();
    }, {once:true});
    fields();
    dialog.showModal();
  }
  global.OffcutZones = Object.freeze({open});
})(window);
