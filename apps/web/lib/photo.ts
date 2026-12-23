/**
 * Redraws a camera photo as a plain JPEG. Phones write the place a photo was taken into the file, and the
 * institution can download that file, so the redraw leaves it out. It also keeps large photos under the upload limit.
 */
export async function cleanPhoto(file: File): Promise<File> {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, 3000 / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.9));
  if (!blob) throw new Error("no image");
  return new File([blob], "Photo.jpg", { type: "image/jpeg" });
}
