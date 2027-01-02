import { DatePicker } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';

export type DateRange = [Dayjs, Dayjs] | null;

type DateRangePickerProps = {
  value: DateRange;
  onChange: (value: DateRange) => void;
  placeholder?: [string, string];
};

/** 列表查询用的起止时间：只选日期时，从开始当天零点到结束当天最后一秒。 */
export default function DateRangePicker({ value, onChange, placeholder = ['开始日期', '结束日期'] }: DateRangePickerProps) {
  return (
    <DatePicker.RangePicker
      showTime={{ defaultOpenValue: [dayjs().startOf('day'), dayjs().endOf('day')] }}
      placeholder={placeholder}
      style={{ width: '100%' }}
      value={value}
      onChange={(next) => onChange(next as DateRange)}
    />
  );
}
