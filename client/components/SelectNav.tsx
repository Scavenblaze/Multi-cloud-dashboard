import { useNavigate } from "react-router";

export function SelectNav({ label, value, options }: { label: string; value: string; options: { value: string; label: string; href: string }[] }) {
  const navigate = useNavigate();
  return (
    <label className="field" style={{ minWidth: 200 }}>
      {label}
      <select
        value={value}
        onChange={(e) => {
          const opt = options.find((o) => o.value === e.target.value);
          if (opt) navigate(opt.href);
        }}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
