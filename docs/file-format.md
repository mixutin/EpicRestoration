---
title: File format
description: How the game serializes its balance files, messages and saves, byte by byte.
---

# File format

Balance files, server messages and save data all use protobuf-net, a C# library that
writes Protocol Buffers without `.proto` files. The field numbers are in the game's
metadata, and every one of them is in the [type reference]({{ '/reference.html' | relative_url }}).

## Read a real record

These 79 bytes are the last event the game ever scheduled. Select any byte, or step
through the fields.

<div class="bytes wide"><div class="hex"><b data-s="0" class="key" style="--k:#f4b22b">0a</b><b data-s="0" style="--k:#f4b22b">1f</b><b data-s="0" style="--k:#f4b22b">63</b><b data-s="0" style="--k:#f4b22b">68</b><b data-s="0" style="--k:#f4b22b">72</b><b data-s="0" style="--k:#f4b22b">69</b><b data-s="0" style="--k:#f4b22b">73</b><b data-s="0" style="--k:#f4b22b">74</b><b data-s="0" style="--k:#f4b22b">6d</b><b data-s="0" style="--k:#f4b22b">61</b><b data-s="0" style="--k:#f4b22b">73</b><b data-s="0" style="--k:#f4b22b">5f</b><b data-s="0" style="--k:#f4b22b">63</b><b data-s="0" style="--k:#f4b22b">61</b><b data-s="0" style="--k:#f4b22b">6d</b><b data-s="0" style="--k:#f4b22b">70</b><b data-s="0" style="--k:#f4b22b">61</b><b data-s="0" style="--k:#f4b22b">69</b><b data-s="0" style="--k:#f4b22b">67</b><b data-s="0" style="--k:#f4b22b">6e</b><b data-s="0" style="--k:#f4b22b">5f</b><b data-s="0" style="--k:#f4b22b">6c</b><b data-s="0" style="--k:#f4b22b">69</b><b data-s="0" style="--k:#f4b22b">76</b><b data-s="0" style="--k:#f4b22b">65</b><b data-s="0" style="--k:#f4b22b">5f</b><b data-s="0" style="--k:#f4b22b">31</b><b data-s="0" style="--k:#f4b22b">32</b><b data-s="0" style="--k:#f4b22b">5f</b><b data-s="0" style="--k:#f4b22b">32</b><b data-s="0" style="--k:#f4b22b">30</b><b data-s="0" style="--k:#f4b22b">32</b><b data-s="0" style="--k:#f4b22b">30</b><b data-s="1" class="key" style="--k:#63b4cf">12</b><b data-s="1" style="--k:#63b4cf">18</b><b data-s="1" style="--k:#63b4cf">65</b><b data-s="1" style="--k:#63b4cf">76</b><b data-s="1" style="--k:#63b4cf">65</b><b data-s="1" style="--k:#63b4cf">6e</b><b data-s="1" style="--k:#63b4cf">74</b><b data-s="1" style="--k:#63b4cf">5f</b><b data-s="1" style="--k:#63b4cf">63</b><b data-s="1" style="--k:#63b4cf">61</b><b data-s="1" style="--k:#63b4cf">6d</b><b data-s="1" style="--k:#63b4cf">70</b><b data-s="1" style="--k:#63b4cf">61</b><b data-s="1" style="--k:#63b4cf">69</b><b data-s="1" style="--k:#63b4cf">67</b><b data-s="1" style="--k:#63b4cf">6e</b><b data-s="1" style="--k:#63b4cf">5f</b><b data-s="1" style="--k:#63b4cf">63</b><b data-s="1" style="--k:#63b4cf">68</b><b data-s="1" style="--k:#63b4cf">72</b><b data-s="1" style="--k:#63b4cf">69</b><b data-s="1" style="--k:#63b4cf">73</b><b data-s="1" style="--k:#63b4cf">74</b><b data-s="1" style="--k:#63b4cf">6d</b><b data-s="1" style="--k:#63b4cf">61</b><b data-s="1" style="--k:#63b4cf">73</b><b data-s="2" class="key" style="--k:#79bf80">18</b><b data-s="2" style="--k:#79bf80">b0</b><b data-s="2" style="--k:#79bf80">bc</b><b data-s="2" style="--k:#79bf80">ac</b><b data-s="2" style="--k:#79bf80">c9</b><b data-s="2" style="--k:#79bf80">05</b><b data-s="3" class="key" style="--k:#ec7a32">20</b><b data-s="3" style="--k:#ec7a32">f0</b><b data-s="3" style="--k:#ec7a32">e4</b><b data-s="3" style="--k:#ec7a32">ed</b><b data-s="3" style="--k:#ec7a32">fe</b><b data-s="3" style="--k:#ec7a32">05</b><b data-s="4" class="key" style="--k:#c48abb">28</b><b data-s="4" style="--k:#c48abb">c0</b><b data-s="4" style="--k:#c48abb">cf</b><b data-s="4" style="--k:#c48abb">a3</b><b data-s="4" style="--k:#c48abb">ff</b><b data-s="4" style="--k:#c48abb">05</b><b data-s="5" class="key" style="--k:#e8806f">30</b><b data-s="5" style="--k:#e8806f">18</b></div><p class="bytes-now" aria-live="polite"></p><button type="button" class="btn">Next field</button><script type="application/json">[{"t": "NameId", "d": "Key byte 0x0a is field 1 (0x0a >> 3) with wire type 2 (0x0a & 7). Type 2 has a length first: 0x1f means 31 bytes of UTF-8 text, \"christmas_campaign_live_12_2020\"."}, {"t": "EventId", "d": "Key byte 0x12 is field 2 (0x12 >> 3) with wire type 2 (0x12 & 7). Type 2 has a length first: 0x18 means 24 bytes of UTF-8 text, \"event_campaign_christmas\"."}, {"t": "EventTeaserStartTimeStamp", "d": "Key byte 0x18 is field 3 (0x18 >> 3) with wire type 0 (0x18 & 7). Type 0 is a varint. Take the low 7 bits of each byte, lowest group first, until a byte is below 0x80. b0 bc ac c9 05 gives 1495998000, or 28 May 2017 19:00 UTC, when the event is first advertised."}, {"t": "EventStartTimeStamp", "d": "Key byte 0x20 is field 4 (0x20 >> 3) with wire type 0 (0x20 & 7). Type 0 is a varint. Take the low 7 bits of each byte, lowest group first, until a byte is below 0x80. f0 e4 ed fe 05 gives 1608217200, or 17 December 2020 15:00 UTC, when it starts."}, {"t": "EventEndTimeStamp", "d": "Key byte 0x28 is field 5 (0x28 >> 3) with wire type 0 (0x28 & 7). Type 0 is a varint. Take the low 7 bits of each byte, lowest group first, until a byte is below 0x80. c0 cf a3 ff 05 gives 1609099200, or 27 December 2020 20:00 UTC, when it ends."}, {"t": "MaximumMatchmakingPlayers", "d": "Key byte 0x30 is field 6 (0x30 >> 3) with wire type 0 (0x30 & 7). Type 0 is a varint. Take the low 7 bits of each byte, lowest group first, until a byte is below 0x80. 18 gives 24, the most players in one group."}]</script></div>

## Container

A balance file is gzip around one `SerializedBalancingDataContainer`:

```
message SerializedBalancingDataContainer {
  map<string, bytes> AllBalancingData = 1;  // full C# type name -> table
  string Version = 2;                       // "0001" in both files
}

message Table {
  repeated Row rows = 1;                    // Row is the type named by the map key
}
```

The map key is the full type name, for example
`ABH.Shared.Events.BalancingData.PvPSeasonManagerBalancingData`.

## How C# types are written

| C# type | Wire type | Encoding |
| --- | --- | --- |
| `int`, `uint`, `long`, `bool`, enum | 0 | Varint. Negative numbers are sign-extended to 64 bits and take 10 bytes. |
| `float` | 5 | 4 bytes, little-endian |
| `double` | 1 | 8 bytes, little-endian |
| `string`, `byte[]` | 2 | Length, then the bytes. Text is UTF-8. |
| Another type | 2 | Length, then the nested message |
| `List<T>` | per item | The field repeats once per item, unpacked |
| `Dictionary<K,V>` | 2 | The field repeats once per entry: key in field 1, value in field 2 |
| `DateTime` | 2 | Nested message, described below |

### Inheritance

A subclass is written as its **base** class. The subclass's own fields go in a nested
message, under a field number the base class reserves for it, and that nested message
comes first. For example, an arena score report is a `BaseRequestDto` whose field 103
holds the `AddPvpScoreRequestDto` fields. Decoding it as a plain
`AddPvpScoreRequestDto` fails.

### DateTime

A nested message with a zigzag-encoded number in field 1 and a unit in field 2,
counted from 1970-01-01:

| Unit | Meaning |
| ---: | --- |
| 0 | Days |
| 1 | Hours |
| 2 | Minutes |
| 3 | Seconds |
| 4 | Milliseconds |
| 5 | Ticks of 100 nanoseconds |
| 15 | Minimum (-1) or maximum (1) value |

The unit is left out when it is 0. The balance tables mostly use Unix timestamps in
seconds instead.

### Missing values

A field with its default value is often missing from the file. Read a missing number as
0 and a missing `bool` as false, unless the class sets its own default. Those class
defaults are not documented yet.

## Decode and edit a file

The tools need Python 3 and nothing else.

```
python tools/balancing.py tables FILE.bytes
python tools/balancing.py decode FILE.bytes out.json
python tools/balancing.py encode out.json NEW.bytes
python tools/balancing.py verify FILE.bytes
```

`verify` decodes a file, encodes it again and compares every byte. Both original files
pass: 3,282,987 and 91,700 bytes after decompression, with no unknown fields. Whether the
game accepts an **edited** file has not been tested.
