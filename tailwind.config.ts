import type { Config } from "tailwindcss";

export default {
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        // 데카사이트 브랜드 색
        brand: {
          navy: "#01366C", // 주색: 헤더·주요 텍스트·기본 버튼
          blue: "#0090D6", // 강조: 강조 버튼·링크·게이지
          cyan: "#5BCCF6", // 보조
        },
      },
    },
  },
  plugins: [],
} satisfies Config;
