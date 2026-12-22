export function cameraKind(label: string) {
  // Browser labels are hints, not hardware authentication.
  if (/droidcam|iriun|epoccam|iphone|android|phone link|connected camera|virtual cam|obs virtual|continuity camera|camo camera|mobile camera|windows virtual|link to windows/i.test(label)) return "linked";
  if (/integrated|built[ -]?in|facetime|internal camera|laptop camera/i.test(label)) return "built-in";
  if (/usb|logitech|brio|external|webcam c\d/i.test(label)) return "external";
  return "other";
}

export type CameraChoice = {id:string; label:string; kind:ReturnType<typeof cameraKind>};
export async function listCameras(media: MediaDevices, valid:()=>boolean) {
  const read = async () => (await media.enumerateDevices()).filter(d => d.kind==="videoinput" && d.deviceId);
  let devices = await read();
  if (!devices.some(d => d.label) && valid()) {
    const probe = await media.getUserMedia({video:true, audio:false});
    try { if (valid()) devices = await read(); }
    finally { probe.getTracks().forEach(t=>t.stop()); }
  }
  if (!devices.length) throw new Error("No selectable camera found. Check your webcam and site permissions.");
  return devices.map<CameraChoice>((d,i)=>({id:d.deviceId,label:d.label || "Camera "+(i+1),kind:cameraKind(d.label)}));
}
export function preferredCamera(list:CameraChoice[]) {
  return list.find(d=>d.kind==="built-in")?.id ?? list.find(d=>d.kind==="external")?.id ?? "";
}
export function cameraConstraints(id?:string): MediaStreamConstraints {
  return {video:{...(id ? {deviceId:{exact:id}} : {facingMode:{ideal:"user"}}),
    width:{ideal:640},height:{ideal:480},frameRate:{ideal:15,max:20}},audio:false};
}
