export function frontendBuildConfig(options: {
  command: string;
  mode: string;
  env: Record<string, string>;
}): { contextPath: string; metadata: Record<string, unknown> | null };

export function productionBuildMetadataPlugin(metadata: Record<string, unknown> | null): {
  name: string;
  generateBundle: () => void;
};
