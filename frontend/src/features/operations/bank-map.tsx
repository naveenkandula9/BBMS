import { divIcon } from "leaflet";
import { MapContainer, Marker, Popup, TileLayer } from "react-leaflet";
import type { Bank } from "./shared";
import "leaflet/dist/leaflet.css";

const pin = divIcon({
  className: "bank-map-pin",
  iconSize: [20, 20],
  iconAnchor: [10, 10],
});

export default function BankMap({ banks }: { banks: Bank[] }) {
  const points = banks.flatMap((bank) =>
    bank.latitude !== null && bank.longitude !== null
      ? [
          {
            bank,
            coordinates: [Number(bank.latitude), Number(bank.longitude)] as [
              number,
              number,
            ],
          },
        ]
      : [],
  );
  const first = points[0];
  if (!first)
    return (
      <p className="text-sm text-muted-foreground">
        None of the matching blood banks have map coordinates.
      </p>
    );
  return (
    <MapContainer
      key={points.map(({ bank }) => bank.id).join(",")}
      bounds={points.map(({ coordinates }) => coordinates)}
      boundsOptions={{ padding: [36, 36], maxZoom: 13 }}
      className="z-0 h-[28rem] rounded-2xl border border-border"
      scrollWheelZoom={false}
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      {points.map(({ bank, coordinates }) => (
        <Marker key={bank.id} icon={pin} position={coordinates}>
          <Popup>
            <strong>{bank.name}</strong>
            <br />
            {bank.address}
            <br />
            {bank.available} reported available
          </Popup>
        </Marker>
      ))}
    </MapContainer>
  );
}
