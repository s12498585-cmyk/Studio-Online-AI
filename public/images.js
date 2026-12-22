"use strict";
const art = $("art"),
  photo = $("photo"),
  native = window.Capacitor?.isNativePlatform?.();
let source = null,
  angle = 0,
  mirror = false;
async function download(canvas, name) {
  if (!canvas.width || canvas.hidden) return;
  const filename = name + "-" + Date.now() + ".png";
  if (native) {
    try {
      const p = window.Capacitor.Plugins;
      const file = await p.Filesystem.writeFile({
        path: filename,
        data: canvas.toDataURL().split(",")[1],
        directory: "CACHE",
      });
      await p.Share.share({ files: [file.uri] });
    } catch {
      alert("Could not share. Try a smaller image.");
    }
    return;
  }
  canvas.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  });
}
$("saveArt").onclick = () => download(art, "landscape");
$("savePhoto").onclick = () => download(photo, "photo");
const controls = [
  ["brightness", "Brightness"],
  ["contrast", "Contrast"],
  ["saturate", "Colour"],
];
for (const [id, title] of controls) {
  const l = document.createElement("label"),
    range = document.createElement("input");
  range.type = "range";
  range.min = 0;
  range.max = 200;
  range.value = 100;
  range.id = id;
  range.oninput = paint;
  l.append(title, range);
  $("sliders").append(l);
}
function paint() {
  if (!source) return;
  const w = angle % 2 ? source.height : source.width,
    h = angle % 2 ? source.width : source.height,
    r = +$("crop").value || w / h;
  photo.width = Math.round(Math.min(w, h * r));
  photo.height = Math.round(Math.min(h, w / r));
  const c = photo.getContext("2d");
  c.translate(photo.width / 2, photo.height / 2);
  c.scale(mirror ? -1 : 1, 1);
  c.rotate((angle * Math.PI) / 2);
  c.filter = controls.map(([id]) => id + "(" + $(id).value + "%)").join(" ");
  c.drawImage(source, -source.width / 2, -source.height / 2);
  $("editStatus").textContent =
    photo.width + " × " + photo.height + " px · Export as PNG";
}
function reset() {
  angle = 0;
  mirror = false;
  $("crop").value = 0;
  for (const [id] of controls) $(id).value = 100;
  paint();
}
function loadPhoto(img) {
  const f = Math.min(1, 2048 / Math.max(img.width, img.height));
  source = document.createElement("canvas");
  source.width = Math.max(1, Math.round(img.width * f));
  source.height = Math.max(1, Math.round(img.height * f));
  source.getContext("2d").drawImage(img, 0, 0, source.width, source.height);
  $("empty").hidden = true;
  photo.hidden = false;
  reset();
  tab("edit");
}
$("editArt").onclick = () => {
  if (!art.hidden) {
    previous = null;
    $("undo").hidden = true;
    loadPhoto(art);
  }
};
$("file").onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    if (
      f.size > 20000000 ||
      !["image/jpeg", "image/png", "image/webp"].includes(f.type)
    )
      throw Error();
    const img = await createImageBitmap(f);
    previous = null;
    $("undo").hidden = true;
    loadPhoto(img);
    img.close();
  } catch {
    alert("Choose a JPG, PNG or WebP file under 20 MB.");
  }
  e.target.value = "";
};
$("rotate").onclick = () => {
  angle = (angle + 1) % 4;
  paint();
};
$("flip").onclick = () => {
  mirror = !mirror;
  paint();
};
$("crop").onchange = paint;
$("reset").onclick = reset;
let previous = null;
$("undo").onclick = () => {
  if (previous) {
    loadPhoto(previous);
    previous = null;
    $("undo").hidden = true;
  }
};
async function requestArt(edit) {
  const button = $(edit ? "aiEdit" : "generate"),
    status = $(edit ? "editStatus" : "artStatus");
  const prompt = $(edit ? "restyle" : "scenePrompt").value.trim();
  if (!prompt || (edit && !source)) {
    status.textContent =
      "Add a description and, for restyling, choose a photo.";
    return;
  }
  const data = {
    kind: edit ? "edit" : "create",
    prompt,
    ratio: $("ratio").value,
  };
  if (!edit) data.mode = $("imageMode").value;
  let copy;
  if (edit) {
    if (
      !confirm(
        "Upload the current photo to your private server for AI restyling? The model may change details.",
      )
    )
      return;
    copy = document.createElement("canvas");
    copy.width = photo.width;
    copy.height = photo.height;
    copy.getContext("2d").drawImage(photo, 0, 0);
    const scale = Math.min(1, 768 / Math.max(copy.width, copy.height));
    const temp = document.createElement("canvas");
    temp.width = Math.max(1, Math.round(copy.width * scale));
    temp.height = Math.max(1, Math.round(copy.height * scale));
    temp.getContext("2d").drawImage(copy, 0, 0, temp.width, temp.height);
    data.image = temp.toDataURL("image/jpeg", 0.9).split(",")[1];
  }
  button.disabled = true;
  status.textContent = "Connecting…";
  try {
    const { image } = await job(data, status);
    const img = new Image();
    img.src = "data:image/png;base64," + image;
    await img.decode();
    if (edit) {
      previous = copy;
      $("undo").hidden = false;
      loadPhoto(img);
    } else {
      art.hidden = false;
      $("blank").hidden = true;
      art.width = img.width;
      art.height = img.height;
      art.getContext("2d").drawImage(img, 0, 0);
    }
    status.textContent = "Tiny-SD · " + img.width + " × " + img.height;
  } catch (e) {
    status.textContent = e.message;
  } finally {
    button.disabled = false;
  }
}
$("generate").onclick = () => requestArt(false);
$("aiEdit").onclick = () => requestArt(true);
