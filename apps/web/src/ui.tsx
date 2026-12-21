import { HouseHeart } from "lucide-react";
export { Button } from "@/components/ui/button";
export function Brand() {
  return (
    <div className="brand">
      <span>
        <HouseHeart size={23} />
      </span>
      My Small Family
    </div>
  );
}
export type Translate = (id: string, en: string) => string;
