import type { CommunityMediaFileView } from "@sintetizing/domain";
import { createContext, type ReactNode, useContext } from "react";
import type { UploadedMediaResult } from "./media-client.js";

export type UploadCommunityMediaFn = (
  file: File
) => Promise<UploadedMediaResult & { readonly label: string; readonly originalSizeBytes: number }>;

export interface MediaRuntimeValue {
  readonly mediaServerUrl: string;
  readonly communityMediaFiles: readonly CommunityMediaFileView[];
  readonly onUploadMedia: UploadCommunityMediaFn | null;
  readonly onNotifyStatus: ((msg: string) => void) | null;
}

const DEFAULT_MEDIA_RUNTIME: MediaRuntimeValue = {
  mediaServerUrl: "",
  communityMediaFiles: [],
  onUploadMedia: null,
  onNotifyStatus: null,
};

const MediaRuntimeContext = createContext<MediaRuntimeValue>(DEFAULT_MEDIA_RUNTIME);

export function MediaRuntimeProvider({
  value,
  children,
}: {
  readonly value: MediaRuntimeValue;
  readonly children: ReactNode;
}) {
  return (
    <MediaRuntimeContext.Provider value={value}>{children}</MediaRuntimeContext.Provider>
  );
}

export function useMediaRuntime(): MediaRuntimeValue {
  return useContext(MediaRuntimeContext);
}
