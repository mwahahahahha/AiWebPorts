export interface MenuItemDef {
  label?: string;
  accel?: string;
  action?: () => void;
  disabled?: boolean;
  checked?: boolean;
  separator?: boolean;
  header?: string;
  submenu?: MenuItemDef[];
  danger?: boolean;
}

export interface MenuDef {
  id: string;
  label: string;
  items: MenuItemDef[];
}
