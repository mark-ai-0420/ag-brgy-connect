export type IndangBarangay = {
  psgc: string
  name: string
  exercise: boolean
}

export const indangBarangaySources = {
  psgcMirror: 'https://psgc.gitlab.io/api/municipalities/042110000/barangays/',
  philAtlas: 'https://www.philatlas.com/luzon/r04a/cavite/indang.html',
} as const

// The mirror URL uses a legacy municipality code; entries use its psgc10DigitCode field.
// PhilAtlas leaves off the mirror’s “(Pob.)” qualifiers for Barangays 1–4.
export const indangBarangays: readonly IndangBarangay[] = [
  { psgc: '0402110001', name: 'Agus-us', exercise: false },
  { psgc: '0402110002', name: 'Alulod', exercise: false },
  { psgc: '0402110003', name: 'Banaba Cerca', exercise: false },
  { psgc: '0402110004', name: 'Banaba Lejos', exercise: false },
  { psgc: '0402110005', name: 'Bancod', exercise: false },
  { psgc: '0402110023', name: 'Barangay 1 (Pob.)', exercise: false },
  { psgc: '0402110024', name: 'Barangay 2 (Pob.)', exercise: false },
  { psgc: '0402110025', name: 'Barangay 3 (Pob.)', exercise: false },
  { psgc: '0402110026', name: 'Barangay 4 (Pob.)', exercise: false },
  { psgc: '0402110006', name: 'Buna Cerca', exercise: false },
  { psgc: '0402110007', name: 'Buna Lejos I', exercise: true },
  { psgc: '0402110032', name: 'Buna Lejos II', exercise: false },
  { psgc: '0402110008', name: 'Calumpang Cerca', exercise: false },
  { psgc: '0402110009', name: 'Calumpang Lejos I', exercise: false },
  { psgc: '0402110010', name: 'Carasuchi', exercise: false },
  { psgc: '0402110012', name: 'Daine I', exercise: true },
  { psgc: '0402110033', name: 'Daine II', exercise: false },
  { psgc: '0402110013', name: 'Guyam Malaki', exercise: false },
  { psgc: '0402110014', name: 'Guyam Munti', exercise: false },
  { psgc: '0402110015', name: 'Harasan', exercise: false },
  { psgc: '0402110011', name: 'Kayquit I', exercise: false },
  { psgc: '0402110034', name: 'Kayquit II', exercise: false },
  { psgc: '0402110035', name: 'Kayquit III', exercise: false },
  { psgc: '0402110016', name: 'Kaytambog', exercise: false },
  { psgc: '0402110036', name: 'Kaytapos', exercise: false },
  { psgc: '0402110018', name: 'Limbon', exercise: false },
  { psgc: '0402110019', name: 'Lumampong Balagbag', exercise: false },
  { psgc: '0402110020', name: 'Lumampong Halayhay', exercise: false },
  { psgc: '0402110022', name: 'Mahabangkahoy Cerca', exercise: false },
  { psgc: '0402110021', name: 'Mahabangkahoy Lejos', exercise: false },
  { psgc: '0402110037', name: 'Mataas na Lupa', exercise: false },
  { psgc: '0402110027', name: 'Pulo', exercise: false },
  { psgc: '0402110028', name: 'Tambo Balagbag', exercise: false },
  { psgc: '0402110029', name: 'Tambo Ilaya', exercise: false },
  { psgc: '0402110031', name: 'Tambo Kulit', exercise: false },
  { psgc: '0402110030', name: 'Tambo Malaki', exercise: false },
]
