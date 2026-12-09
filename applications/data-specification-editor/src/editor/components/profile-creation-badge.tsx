import AddIcon from "@mui/icons-material/Add";
import { Tooltip, Typography } from "@mui/material";
import type { ReactNode } from "react";

export function ProfileCreationBadge({ label, explanation }: { label: string; explanation: ReactNode }) {
  return (
    <Tooltip describeChild title={explanation}>
      <Typography
        component="span"
        variant="caption"
        color="primary"
        tabIndex={0}
        sx={{ ml: 1, flexShrink: 0, display: "inline-flex", alignItems: "center", gap: 0.5 }}
      >
        <AddIcon fontSize="inherit" />
        {label}
      </Typography>
    </Tooltip>
  );
}
