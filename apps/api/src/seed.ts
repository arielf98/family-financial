const expense = [
  [
    "home",
    "Rumah tangga|Household",
    "Sewa|Rent",
    "Listrik|Electricity",
    "Air|Water",
    "Internet|Internet",
    "Perlengkapan|Supplies",
  ],
  [
    "cart",
    "Makanan|Food",
    "Belanja dapur|Groceries",
    "Makan di luar|Dining out",
    "Pesan antar|Food delivery",
    "Camilan|Snacks",
  ],
  [
    "car",
    "Transportasi|Transport",
    "BBM|Fuel",
    "Parkir|Parking",
    "Tol|Tolls",
    "Angkutan umum|Public transport",
    "Servis|Maintenance",
  ],
  [
    "heart",
    "Anak|Children",
    "Popok|Diapers",
    "Perlengkapan bayi|Baby supplies",
    "Pakaian|Clothing",
    "Vaksinasi|Vaccination",
    "Pendidikan|Education",
  ],
  [
    "heart",
    "Kesehatan|Health",
    "Dokter|Doctor",
    "Obat|Medicine",
    "Rumah sakit|Hospital",
    "Asuransi|Insurance",
  ],
  [
    "gift",
    "Pribadi|Personal",
    "Pakaian|Clothing",
    "Perawatan|Personal care",
    "Hobi|Hobbies",
  ],
  [
    "gift",
    "Hiburan|Entertainment",
    "Liburan|Vacation",
    "Hotel|Hotel",
    "Film|Movies",
    "Langganan|Subscriptions",
  ],
  [
    "bank",
    "Kewajiban|Obligations",
    "Bunga pinjaman|Loan interest",
    "Biaya|Fees",
    "Pajak|Taxes",
  ],
  [
    "gift",
    "Sosial|Social",
    "Hadiah|Gifts",
    "Donasi|Donations",
    "Bantuan keluarga|Family support",
  ],
  ["wallet", "Lainnya|Other", "Aneka|Miscellaneous"],
] as const;
const income = [
  "Gaji|Salary",
  "Bonus|Bonus",
  "THR|Holiday allowance",
  "Kerja lepas|Freelance",
  "Bisnis|Business",
  "Bunga|Interest",
  "Pemasukan lain|Other income",
];
export function seedCategories(db: D1Database, workspace: string) {
  const rows: {
    id: string;
    icon: string;
    kind: string;
    parent: string | null;
    name: string;
    label: string;
  }[] = [];
  function add(
    pair: string,
    icon: string,
    kind: string,
    parent: string | null = null,
  ) {
    const id = crypto.randomUUID();
    const [name = "", label = ""] = pair.split("|");
    rows.push({ id, icon, kind, parent, name, label });
    return id;
  }
  for (const [icon, root, ...children] of expense) {
    const parent = add(root, icon, "expense");
    for (const child of children) add(child, icon, "expense", parent);
  }
  for (const item of income) add(item, "bank", "income");
  return db
    .prepare(
      `INSERT INTO categories(id,workspace,name,normalized,kind,color,icon,parent,label)
 SELECT value->>'id',?,value->>'name',lower(value->>'name'),value->>'kind','emerald',value->>'icon',value->>'parent',value->>'label' FROM json_each(?)`,
    )
    .bind(workspace, JSON.stringify(rows));
}
