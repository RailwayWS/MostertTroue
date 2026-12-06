import React, { useState } from "react";

// Whole-number input that lets you clear and retype freely, and only saves
// values that are in range; anything else snaps back when you leave it.
const ConfigField = ({ label, value, min, max, onChange }) => {
    const [text, setText] = useState(null);

    return (
        <label className="admin-field">
            <span>{label}</span>
            <input
                type="number"
                inputMode="numeric"
                min={min}
                max={max}
                step={1}
                value={text ?? value}
                onChange={(e) => {
                    setText(e.target.value);
                    const n = Number(e.target.value);
                    if (
                        e.target.value !== "" &&
                        Number.isInteger(n) &&
                        n >= min &&
                        n <= max
                    ) {
                        onChange(n);
                    }
                }}
                onBlur={() => setText(null)}
            />
        </label>
    );
};

export default ConfigField;
