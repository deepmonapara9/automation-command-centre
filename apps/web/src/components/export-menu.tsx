"use client";

import { Download } from "lucide-react";
import { Menu, MenuItem } from "@/components/menu";
import { Button } from "@/components/ui";
import { useToast } from "@/components/toast";
import { download, stamp } from "@/lib/export";

export type ExportFile = { label: string; filename: string; mime: string; build: () => string };

/** "Export" button with a file-type choice. Says what was saved, and refuses when there is nothing. */
export function ExportMenu({ files, count }: { files: ExportFile[]; count: number }) {
  const toast = useToast();
  return (
    <Menu
      width="w-52"
      trigger={
        <Button size="sm">
          <Download aria-hidden className="size-4" /> Export
        </Button>
      }
    >
      {files.map((f) => (
        <MenuItem
          key={f.label}
          onSelect={() => {
            if (count === 0) {
              toast.error("Nothing to export with the current filters.");
              return;
            }
            const name = f.filename.replace("{date}", stamp());
            download(name, f.build(), f.mime);
            toast.success(`Saved ${name} with ${count} ${count === 1 ? "row" : "rows"}.`);
          }}
        >
          {f.label}
        </MenuItem>
      ))}
    </Menu>
  );
}
