import { useRef, type ReactNode } from "react";
import { addImages } from "@/store";

export function FilePicker({
  children,
  className,
  onFiles,
  multiple = true,
}: {
  children: ReactNode;
  className?: string;
  onFiles?: (files: File[]) => void;
  multiple?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button className={className} onClick={() => ref.current?.click()}>
        {children}
      </button>
      <input
        ref={ref}
        type="file"
        accept="image/*"
        multiple={multiple}
        className="hidden"
        onChange={(e) => {
          const fs = e.target.files ? [...e.target.files] : [];
          e.target.value = "";
          if (!fs.length) return;
          if (onFiles) onFiles(fs);
          else addImages(fs);
        }}
      />
    </>
  );
}
