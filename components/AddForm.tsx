"use client";

import { useRef, useState } from "react";
import { MAX_PAGES, pagesFromFile, turnPage, type PageDraft } from "@/lib/client/pages";
import { asAppError } from "@/lib/client/reader";
import type { AppError } from "@/lib/errors";
import type { Sample } from "@/lib/samples";
import { ErrorNote, type ScreenProps } from "./common";
import { CameraIcon, FileIcon, TrashIcon, TurnIcon } from "./icons";

// Listing only these types makes an iPhone convert its HEIC photos to JPEG by itself.
const ACCEPT = "image/jpeg,image/png,image/webp,image/gif,application/pdf";

export function AddForm({
  t,
  language,
  pages,
  samples,
  onPages,
  onRead,
}: ScreenProps & {
  pages: PageDraft[];
  samples: readonly Sample[];
  onPages: (change: (pages: PageDraft[]) => PageDraft[]) => void;
  onRead: () => void;
}) {
  const camera = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

  const add = async (chosen: readonly File[], replace = false) => {
    setBusy(true);
    setError(null);
    try {
      let room = MAX_PAGES - (replace ? 0 : pages.length);
      const added: PageDraft[] = [];
      for (const file of chosen) {
        const drafts = await pagesFromFile(file, room);
        room -= drafts.length;
        added.push(...drafts);
      }
      onPages((now) => [...(replace ? [] : now), ...added]);
    } catch (e) {
      setError(asAppError(e));
    } finally {
      setBusy(false);
    }
  };

  const openSample = async (sample: Sample) => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/samples/${sample.file}`);
      if (!response.ok) throw new Error(`sample ${response.status}`);
      await add([new File([await response.blob()], sample.file)], true);
    } catch (e) {
      setError(asAppError(e));
      setBusy(false);
    }
  };

  const turn = async (page: PageDraft) => {
    setBusy(true);
    try {
      const turned = await turnPage(page, 90);
      onPages((now) => now.map((p) => (p.id === page.id ? turned : p)));
    } catch (e) {
      setError(asAppError(e));
    } finally {
      setBusy(false);
    }
  };

  const inputs = [
    { ref: camera, capture: "environment" as const, multiple: false },
    { ref: files, capture: undefined, multiple: true },
  ];

  return (
    <main className="screen add">
      <h1>{t("addTitle")}</h1>
      <p className="lead">{t("addHelp")}</p>

      {inputs.map(({ ref, capture, multiple }, i) => (
        <input
          key={i}
          ref={ref}
          type="file"
          hidden
          accept={capture ? "image/*" : ACCEPT}
          capture={capture}
          multiple={multiple}
          onChange={(event) => {
            const chosen = [...(event.target.files ?? [])];
            event.target.value = ""; // So the same file can be chosen again.
            if (chosen.length) void add(chosen);
          }}
        />
      ))}

      {pages.length < MAX_PAGES && (
        <div className="add-buttons">
          <button type="button" className={pages.length ? "button" : "button button--main"} disabled={busy} onClick={() => camera.current?.click()}>
            <CameraIcon />
            {t("takePhoto")}
          </button>
          <button type="button" className="button" disabled={busy} onClick={() => files.current?.click()}>
            <FileIcon />
            {pages.length ? t("addAnother") : t("chooseFile")}
          </button>
        </div>
      )}

      {busy && (
        <p className="working" role="status">
          {t("opening")}
        </p>
      )}
      {error && <ErrorNote error={error} language={language} />}

      {pages.length > 0 && (
        <section className="drafts">
          <h2>{t("uprightQuestion")}</h2>
          <ul>
            {pages.map((page, i) => (
              <li key={page.id}>
                {/* eslint-disable-next-line @next/next/no-img-element -- a local blob */}
                <img src={page.url} alt={`${t("page")} ${i + 1}`} />
                <div className="row">
                  <button type="button" className="button button--small" disabled={busy} onClick={() => void turn(page)}>
                    <TurnIcon />
                    {t("turn")}
                  </button>
                  <button
                    type="button"
                    className="button button--small"
                    disabled={busy}
                    onClick={() => onPages((now) => now.filter((p) => p.id !== page.id))}
                  >
                    <TrashIcon />
                    {t("remove")}
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <button type="button" className="button button--main button--wide" disabled={busy} onClick={onRead}>
            {t("readMyForm")}
          </button>
          <p className="small-print">{t("whatIsSent")}</p>
        </section>
      )}

      {pages.length === 0 && samples.length > 0 && (
        <section className="samples">
          <h2>{t("orSample")}</h2>
          <p>{t("sampleNote")}</p>
          <ul>
            {samples.map((sample) => (
              <li key={sample.file}>
                <button type="button" disabled={busy} onClick={() => void openSample(sample)}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- small static thumbnails */}
                  <img src={`/samples/${sample.thumbnail}`} alt="" loading="lazy" />
                  <span lang="en" dir="ltr">
                    {sample.title}
                    <small>{sample.about}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
