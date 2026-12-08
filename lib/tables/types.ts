/** Rows of the tables screen (/app/tables) and the QR sheet. */

export interface SetupArea {
  id: string;
  name: string;
  sort_order: number;
  is_active: boolean;
}

export interface SetupTable {
  id: string;
  area_id: string | null;
  name: string;
  seats: number;
  sort_order: number;
  is_active: boolean;
  qr_token: string;
  /** A running order sits at this table (only known to staff who can see orders). */
  busy: boolean;
}

export interface TableSetup {
  areas: SetupArea[];
  tables: SetupTable[];
}
