import type { SVGProps } from "react";

const Icon = ({ children, ...props }: SVGProps<SVGSVGElement>) => (
  <svg
    viewBox="0 0 24 24"
    width="1.35em"
    height="1.35em"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
    {...props}
  >
    {children}
  </svg>
);

export const SpeakerIcon = () => (
  <Icon>
    <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" />
    <path d="M15.5 9.2a4 4 0 0 1 0 5.6M18.2 6.5a8 8 0 0 1 0 11" />
  </Icon>
);
export const StopIcon = () => (
  <Icon>
    <path d="M7 7h10v10H7z" fill="currentColor" />
  </Icon>
);
export const CameraIcon = () => (
  <Icon>
    <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
    <circle cx="12" cy="13" r="3.5" />
  </Icon>
);
export const FileIcon = () => (
  <Icon>
    <path d="M6 3h8l4 4v14H6z" />
    <path d="M14 3v4h4M9 12h6M9 16h6" />
  </Icon>
);
export const TurnIcon = () => (
  <Icon>
    <path d="M19 12a7 7 0 1 1-2.2-5.1" />
    <path d="M19 3v5h-5" />
  </Icon>
);
export const TrashIcon = () => (
  <Icon>
    <path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13" />
  </Icon>
);
export const CheckIcon = () => (
  <Icon strokeWidth={2.6}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </Icon>
);
export const LookIcon = () => (
  <Icon>
    <path d="M12 3 2.5 20h19z" />
    <path d="M12 10v4.5M12 17.4v.1" />
  </Icon>
);
export const HandIcon = () => (
  <Icon>
    <path d="m14.5 4.5 5 5L8 21H3v-5z" />
    <path d="m12 7 5 5" />
  </Icon>
);
export const QuestionIcon = () => (
  <Icon>
    <circle cx="12" cy="12" r="9" />
    <path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.1 1-1.1 1.8M12 16.8v.1" />
  </Icon>
);
export const DownloadIcon = () => (
  <Icon>
    <path d="M12 4v11M7.5 11 12 15.5 16.5 11M5 20h14" />
  </Icon>
);
export const SendIcon = () => (
  <Icon className="flip-in-rtl">
    <path d="M4 12h15M13 6l6 6-6 6" />
  </Icon>
);
export const BackIcon = () => (
  <Icon className="flip-in-rtl">
    <path d="M20 12H5M11 6l-6 6 6 6" />
  </Icon>
);
export const LanguageIcon = () => (
  <Icon>
    <circle cx="12" cy="12" r="9" />
    <path d="M3 12h18M12 3c3 3 3.5 6 3.5 9s-.5 6-3.5 9c-3-3-3.5-6-3.5-9S9 6 12 3" />
  </Icon>
);

/** Two sheets of paper joined by one pen stroke. */
export const BrandMark = () => (
  <svg viewBox="0 0 40 28" width="40" height="28" aria-hidden="true" focusable="false">
    <path d="M3 9h11v16H3z" fill="#fff" />
    <path d="M26 9h11v16H26z" fill="#ffe884" />
    <path d="M8.5 15C12 1.5 28 1.5 31.5 15" fill="none" stroke="#8fa8ff" strokeWidth="2.6" strokeLinecap="round" />
    <path d="M6 18.5h5M6 21.5h5M29 18.5h5M29 21.5h5" stroke="#14203a" strokeWidth="1.4" strokeLinecap="round" opacity=".55" />
  </svg>
);
