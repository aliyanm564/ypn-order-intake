"use client";

import { CheckCircle2Icon, FileUpIcon, Loader2Icon, XCircleIcon } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export type UploadItem = {
  key: string;
  filename: string;
  state: "uploading" | "reading" | "done" | "error";
  error?: string;
  documentId?: string;
};

const STATE_LABEL: Record<UploadItem["state"], string> = {
  uploading: "Uploading…",
  reading: "Reading with AI…",
  done: "Done",
  error: "Error",
};

export function UploadCard({ uploads, onFiles }: { uploads: UploadItem[]; onFiles: (files: File[]) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  function take(list: FileList | null) {
    const files = Array.from(list ?? []);
    if (files.length > 0) onFiles(files);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Upload a purchase order</CardTitle>
        <CardDescription>PDF only, up to 10 MB. The AI reads it; nothing is entered until you approve.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            take(e.dataTransfer.files);
          }}
          className={cn(
            "flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed px-6 py-8 text-center text-sm transition-colors",
            dragging ? "border-primary bg-primary/5" : "border-border",
          )}
        >
          <FileUpIcon className="size-6 text-muted-foreground" />
          <p className="text-muted-foreground">Drag a PDF here, or</p>
          <Button type="button" onClick={() => inputRef.current?.click()}>
            Choose file
          </Button>
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,.pdf"
            multiple
            className="hidden"
            onChange={(e) => {
              take(e.target.files);
              e.target.value = "";
            }}
          />
        </div>

        {uploads.length > 0 && (
          <ul className="flex flex-col gap-2 text-sm">
            {uploads.map((u) => (
              <li key={u.key} className="flex items-center gap-2">
                {u.state === "done" && <CheckCircle2Icon className="size-4 text-green-600" />}
                {u.state === "error" && <XCircleIcon className="size-4 text-red-600" />}
                {(u.state === "uploading" || u.state === "reading") && (
                  <Loader2Icon className="size-4 animate-spin text-primary" />
                )}
                <span className="max-w-72 truncate">{u.filename}</span>
                <span className={cn("text-muted-foreground", u.state === "error" && "text-red-700")}>
                  {u.state === "error" && u.error ? u.error : STATE_LABEL[u.state]}
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
