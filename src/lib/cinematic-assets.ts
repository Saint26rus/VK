import originalIcons from "./approved-app-artwork.json";

export const cinematicPhonePoster = "/artwork/cinema/phone-studio.webp";
export const cinematicAppIcons = [
  originalIcons.max,
  originalIcons["vk-original"],
  originalIcons["sber-finance-online"],
  originalIcons["avito-ios"],
  originalIcons.rutube,
  originalIcons["mail-ru"],
  originalIcons["vk-music"],
  originalIcons["vk-video"],
];

export const cinematicDockIcons = [
  originalIcons["yandex-pay"],
  originalIcons.rutube,
  originalIcons["vk-original"],
  originalIcons.max,
];

export const cinematicPhotoPosters = {
  phone: "/artwork/cinema/phone-popular.svg",
  orbit: "/artwork/cinema/orbit-popular.svg",
  installer: "/artwork/cinema/installer-popular.svg",
} as const;
